import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { expect, it } from "vitest";
import {
  checkHttpHealth,
  DockerDeploymentRuntimeManager,
} from "../../packages/runtime/src/index.js";

const execute = promisify(execFile);

it.each(["healthy", "node", "python", "delayed-startup", "structured-logs", "unhealthy"] as const)(
  "runs the %s example from the repository root under runtime restrictions",
  async (example) => {
    const imageReference = `launchrail-example-acceptance:${example}-${randomUUID()}`;
    const configDirectory = await mkdtemp(join(tmpdir(), "launchrail-example-docker-"));
    const identity = {
      deploymentId: randomUUID(),
      organizationId: randomUUID(),
      projectId: randomUUID(),
      workItemId: randomUUID(),
    };
    const manager = new DockerDeploymentRuntimeManager({
      dockerConfigDirectory: configDirectory,
      timeoutMs: 5000,
    });
    let containerId: string | undefined;
    try {
      await execute(
        "docker",
        [
          "buildx",
          "build",
          "--builder",
          process.env.LAUNCHRAIL_BUILDX_BUILDER ?? "launchrail-builder",
          "--file",
          `examples/apps/${example}/Dockerfile`,
          "--load",
          "--provenance=false",
          "--sbom=false",
          "--network=none",
          "--tag",
          imageReference,
          ".",
        ],
        { maxBuffer: 4 * 1024 * 1024 },
      );
      const inspected = JSON.parse(
        (await execute("docker", ["image", "inspect", imageReference])).stdout,
      )[0] as { Id: string };
      const runtime = await manager.start({
        identity,
        image: {
          imageId: inspected.Id,
          imageReference,
          manifestDigest: inspected.Id,
          platform: "linux/amd64",
        },
        healthCheckPort: 3000,
        runtimeConfig: {
          cpuMillicores: 500,
          memoryMegabytes: 256,
          processLimit: 64,
          readOnlyRootFilesystem: true,
        },
        signal: new AbortController().signal,
      });
      containerId = runtime.containerId;
      const readinessStarted = performance.now();
      const readinessBudgetMs = 30000;
      if (example === "delayed-startup") {
        const healthResult = await checkHttpHealth({
          host: "127.0.0.1",
          port: runtime.hostPort,
          path: "/",
          timeoutMs: 15000,
        });
        expect(healthResult.statusCode).toBe(200);
        expect(healthResult.durationMs).toBeGreaterThanOrEqual(1500);
      }
      let response: Response | undefined;
      while (performance.now() - readinessStarted < readinessBudgetMs) {
        try {
          response = await fetch(
            `http://127.0.0.1:${runtime.hostPort}${example === "unhealthy" ? "/missing-health" : "/"}`,
            {
              signal: AbortSignal.timeout(
                Math.max(
                  1,
                  Math.min(
                    1000,
                    Math.ceil(readinessBudgetMs - (performance.now() - readinessStarted)),
                  ),
                ),
              ),
            },
          );
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      if (response === undefined) {
        const logs = await execute("docker", ["logs", "--tail", "30", runtime.containerId], {
          maxBuffer: 65536,
        });
        const state = await execute("docker", [
          "inspect",
          "--format",
          "{{json .State}}",
          runtime.containerId,
        ]);
        const processes = await execute("docker", ["top", runtime.containerId], {
          maxBuffer: 65536,
        });
        const processStatus = await execute(
          "docker",
          ["exec", runtime.containerId, "cat", "/proc/1/status"],
          { timeout: 5000, maxBuffer: 65536 },
        ).catch(() => ({ stdout: "Process status unavailable" }));
        throw new Error(
          `Example ${example} did not become reachable: ${state.stdout.trim()}\n${logs.stdout}${logs.stderr}\n${processes.stdout}\n${processStatus.stdout}`,
        );
      }
      expect(response?.status).toBe(example === "unhealthy" ? 404 : 200);
      expect(performance.now() - readinessStarted).toBeLessThanOrEqual(readinessBudgetMs);
      process.stdout.write(
        `${JSON.stringify({
          scenario: "example-runtime-readiness",
          example,
          durationMs: performance.now() - readinessStarted,
          readinessBudgetMs,
        })}\n`,
      );
      const body = await response?.text();
      if (example === "node" || example === "python" || example === "structured-logs")
        expect(JSON.parse(body ?? "")).toMatchObject({ healthy: true });
      if (example === "delayed-startup") {
        expect(JSON.parse(body ?? "")).toMatchObject({
          healthy: true,
          startupDelayMs: 2000,
        });
      }
      if (example === "structured-logs") {
        const rawLogs = await manager.readLogs({
          containerId: runtime.containerId,
          identity,
          tail: 20,
          signal: new AbortController().signal,
        });
        const parsedEvents = rawLogs
          .trim()
          .split("\n")
          .filter((line) => line.length > 0)
          .map((line) => {
            const firstBrace = line.indexOf("{");
            expect(firstBrace).toBeGreaterThanOrEqual(0);
            return JSON.parse(line.slice(firstBrace)) as { event?: string; level?: string };
          });
        expect(parsedEvents.some((entry) => entry.event === "server_listening")).toBe(true);
        expect(parsedEvents.some((entry) => entry.event === "http_request")).toBe(true);
      }
      if (example === "healthy") expect(body).toContain("LaunchRail deployment is healthy");
    } finally {
      if (containerId !== undefined)
        await manager.stop({ containerId, identity, signal: new AbortController().signal });
      await execute("docker", ["image", "rm", "--force", imageReference]).catch(() => undefined);
      await rm(configDirectory, { recursive: true, force: true });
    }
  },
  180000,
);
