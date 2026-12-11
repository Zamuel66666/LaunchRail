#!/usr/bin/env node

import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { benchmarkEnvironment } from "./benchmark-environment.mjs";

const arguments_ = new Map(
  process.argv.slice(2).map((argument) => {
    const [name, value] = argument.split("=", 2);
    return [name.replace(/^--/u, ""), value];
  }),
);

function positiveInteger(name, fallback, maximum) {
  const value = arguments_.get(name);
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new RangeError(`${name} must be an integer between 1 and ${maximum}`);
  }
  return parsed;
}

const mode = arguments_.get("mode") ?? "all";
if (!["all", "build-cache", "logs", "webhooks"].includes(mode)) {
  throw new RangeError("mode must be one of all, build-cache, logs, webhooks");
}

const requests = positiveInteger("requests", 100, 10_000);
const concurrency = positiveInteger("concurrency", 8, 100);
const warmup = positiveInteger("warmup", 10, 1_000);

function assertLoopbackOrigin(raw, label) {
  const parsed = new URL(raw);
  const hostname = parsed.hostname.replace(/^\[|\]$/gu, "");
  if (
    !["127.0.0.1", "localhost", "::1"].includes(hostname) ||
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error(`${label} must be a credential-free loopback HTTP(S) origin`);
  }
  return parsed.origin;
}

function summarize(latencies) {
  const sorted = [...latencies].sort((left, right) => left - right);
  const percentile = (fraction) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
  return {
    samples: sorted.length,
    min: Number(sorted[0].toFixed(3)),
    median: Number(percentile(0.5).toFixed(3)),
    p95: Number(percentile(0.95).toFixed(3)),
    max: Number(sorted.at(-1).toFixed(3)),
  };
}

async function runPool(count, workers, worker) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(count, workers) }, async () => {
      while (next < count) {
        const index = next++;
        results[index] = await worker(index);
      }
    }),
  );
  return results;
}

const startedAt = new Date().toISOString();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const report = {
  schemaVersion: 1,
  scenario: "operational-benchmarks",
  mode,
  startedAt,
  node: process.version,
  platform: process.platform,
  architecture: process.arch,
  environment: benchmarkEnvironment(),
  results: {},
  limitations: [
    "Single-host local measurements only; results depend on cache state, host load, and configured limits.",
    "Build cache comparison builds the minimal healthy example context twice under the configured BuildKit builder.",
  ],
};

if (mode === "logs" || mode === "all") {
  const apiOrigin = assertLoopbackOrigin(
    process.env.LAUNCHRAIL_BENCHMARK_API_URL ?? "http://127.0.0.1:4000",
    "LAUNCHRAIL_BENCHMARK_API_URL",
  );
  const webOrigin = assertLoopbackOrigin(
    process.env.WEB_ORIGIN ?? "http://localhost:3000",
    "WEB_ORIGIN",
  );
  const organizationId = process.env.LAUNCHRAIL_BENCHMARK_ORGANIZATION_ID ?? "";
  const deploymentId = process.env.LAUNCHRAIL_BENCHMARK_DEPLOYMENT_ID ?? "";
  const sessionCookie = process.env.LAUNCHRAIL_BENCHMARK_SESSION_COOKIE ?? "";
  if (!uuid.test(organizationId) || !uuid.test(deploymentId)) {
    throw new Error(
      "LAUNCHRAIL_BENCHMARK_ORGANIZATION_ID and LAUNCHRAIL_BENCHMARK_DEPLOYMENT_ID must be UUIDs",
    );
  }
  if (!/^launchrail_session=[A-Za-z0-9_-]{43}$/u.test(sessionCookie)) {
    throw new Error("Session cookie must be one default-format launchrail_session token");
  }
  const path = `/v1/organizations/${organizationId}/deployments/${deploymentId}/build-logs?limit=200`;
  const headers = { accept: "application/json", cookie: sessionCookie, origin: webOrigin };
  const queryLogs = async () => {
    const started = performance.now();
    try {
      const response = await fetch(new URL(path, apiOrigin), {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      const body = await response.json().catch(() => null);
      const logs = body?.logs;
      const ordered =
        Array.isArray(logs) &&
        logs.every(
          (entry, idx) => idx === 0 || Number(entry?.sequence) > Number(logs[idx - 1]?.sequence),
        );
      return {
        latencyMs: performance.now() - started,
        status: response.status,
        valid: response.ok && ordered,
      };
    } catch {
      return { latencyMs: performance.now() - started, status: 0, valid: false };
    }
  };
  await runPool(warmup, concurrency, queryLogs);
  const started = performance.now();
  const measured = await runPool(requests, concurrency, queryLogs);
  const elapsedSeconds = (performance.now() - started) / 1_000;
  const errors = measured.filter((entry) => !entry.valid).length;
  report.results.logs = {
    requests,
    concurrency,
    warmupRequests: warmup,
    elapsedSeconds: Number(elapsedSeconds.toFixed(3)),
    requestsPerSecond: Number((requests / elapsedSeconds).toFixed(2)),
    invalidOrFailedResponses: errors,
    latencyMs: summarize(measured.map((entry) => entry.latencyMs)),
  };
  if (errors > 0) process.exitCode = 1;
}

if (mode === "webhooks" || mode === "all") {
  if (
    process.env.LAUNCHRAIL_BENCHMARK_ALLOW_RELEASE_MUTATION !==
    "I_UNDERSTAND_THIS_CREATES_A_DEPLOYMENT"
  ) {
    throw new Error(
      "Set LAUNCHRAIL_BENCHMARK_ALLOW_RELEASE_MUTATION=I_UNDERSTAND_THIS_CREATES_A_DEPLOYMENT for webhook benchmarks",
    );
  }
  const apiOrigin = assertLoopbackOrigin(
    process.env.LAUNCHRAIL_BENCHMARK_API_URL ?? "http://127.0.0.1:4000",
    "LAUNCHRAIL_BENCHMARK_API_URL",
  );
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? "";
  const repositoryOwner = process.env.LAUNCHRAIL_BENCHMARK_REPOSITORY_OWNER ?? "";
  const repositoryName = process.env.LAUNCHRAIL_BENCHMARK_REPOSITORY_NAME ?? "";
  const branch = process.env.LAUNCHRAIL_BENCHMARK_BRANCH ?? "main";
  const sourceRevision = process.env.LAUNCHRAIL_BENCHMARK_SOURCE_REVISION ?? "";
  if (secret.length === 0 || repositoryOwner.length === 0 || repositoryName.length === 0) {
    throw new Error(
      "GITHUB_WEBHOOK_SECRET, LAUNCHRAIL_BENCHMARK_REPOSITORY_OWNER, and LAUNCHRAIL_BENCHMARK_REPOSITORY_NAME are required",
    );
  }
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/u.test(sourceRevision)) {
    throw new Error("LAUNCHRAIL_BENCHMARK_SOURCE_REVISION must be a full lowercase Git commit SHA");
  }
  const deliveryId = randomUUID();
  const payload = JSON.stringify({
    after: sourceRevision,
    ref: `refs/heads/${branch}`,
    repository: { name: repositoryName, owner: { login: repositoryOwner } },
  });
  const signature = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
  const sendDelivery = async () => {
    const started = performance.now();
    try {
      const response = await fetch(new URL("/v1/webhooks/github", apiOrigin), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-delivery": deliveryId,
          "x-github-event": "push",
          "x-hub-signature-256": signature,
        },
        body: payload,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      await response.text();
      return {
        latencyMs: performance.now() - started,
        status: response.status,
        valid: response.status === 200 || response.status === 202,
      };
    } catch {
      return { latencyMs: performance.now() - started, status: 0, valid: false };
    }
  };
  const started = performance.now();
  const initial = await sendDelivery();
  const duplicates = await runPool(Math.max(1, requests - 1), concurrency, sendDelivery);
  const measured = [initial, ...duplicates];
  const elapsedSeconds = (performance.now() - started) / 1_000;
  const accepted202 = measured.filter((entry) => entry.status === 202).length;
  const deduplicated200 = measured.filter((entry) => entry.status === 200).length;
  const errors = measured.filter((entry) => !entry.valid).length;
  report.results.webhooks = {
    totalDeliveries: measured.length,
    concurrency,
    elapsedSeconds: Number(elapsedSeconds.toFixed(3)),
    deliveriesPerSecond: Number((measured.length / elapsedSeconds).toFixed(2)),
    accepted202,
    deduplicated200,
    invalidOrFailedResponses: errors,
    latencyMs: summarize(measured.map((entry) => entry.latencyMs)),
  };
  if (errors > 0 || accepted202 !== 1 || deduplicated200 !== measured.length - 1) {
    process.exitCode = 1;
  }
}

if (mode === "build-cache") {
  const { BuildKitImageBuilder } = await import("../packages/build/dist/index.js");
  const { GitHubRepositoryProvider, HardenedGitRepositoryCheckout } =
    await import("../packages/source/dist/index.js");
  const buildRoot = await mkdtemp(join(tmpdir(), "launchrail-bench-build-"));
  const sourceRoot = await mkdtemp(join(tmpdir(), "launchrail-bench-source-"));
  const repositoryOwner = (
    process.env.LAUNCHRAIL_BENCHMARK_REPOSITORY_OWNER ?? "zamuel66666"
  ).toLowerCase();
  const repositoryName = (
    process.env.LAUNCHRAIL_BENCHMARK_REPOSITORY_NAME ?? "launchrail"
  ).toLowerCase();
  const sourceRevision = process.env.LAUNCHRAIL_BENCHMARK_SOURCE_REVISION ?? "";
  if (!/^[0-9a-f]{40}$/u.test(sourceRevision)) {
    throw new Error("LAUNCHRAIL_BENCHMARK_SOURCE_REVISION must be a 40-char commit SHA");
  }
  const builder = new BuildKitImageBuilder({
    buildRootDirectory: buildRoot,
    builderName: process.env.LAUNCHRAIL_BUILDX_BUILDER ?? "launchrail-builder",
    dockerConfigDirectory:
      process.env.DOCKER_CONFIG ?? join(process.cwd(), ".launchrail/builds/docker-config"),
    platform: "linux/amd64",
    timeoutMs: 120_000,
  });
  const provider = new GitHubRepositoryProvider();
  const checkout = new HardenedGitRepositoryCheckout({ rootDirectory: sourceRoot });
  const checkoutKey = randomUUID();
  try {
    const resolvedRevision = await provider.resolveRevision({
      repository: { owner: repositoryOwner, repository: repositoryName },
      revision: sourceRevision,
      signal: AbortSignal.timeout(30_000),
    });
    const prepared = await checkout.prepare({
      checkoutKey,
      dockerfilePath: "examples/apps/healthy/Dockerfile",
      resolvedRevision,
      signal: AbortSignal.timeout(60_000),
    });
    const runBuild = async (attempt) => {
      const identity = {
        deploymentId: randomUUID(),
        organizationId: randomUUID(),
        projectId: randomUUID(),
        sourceRevision: prepared.commitSha,
        treeRevision: prepared.treeSha,
        workItemId: randomUUID(),
      };
      const started = performance.now();
      const image = await builder.build(
        {
          attempt,
          context: {
            contextDirectory: prepared.directory,
            contextSha256: prepared.contextSha256,
            dockerfilePath: prepared.dockerfile.relativePath,
            dockerfileResolvedPath: prepared.dockerfile.resolvedRelativePath,
            dockerfileSha256: prepared.dockerfile.sha256,
          },
          identity,
          signal: AbortSignal.timeout(120_000),
        },
        { write: async () => undefined },
      );
      const durationMs = performance.now() - started;
      await builder.remove({ attempt, identity, signal: AbortSignal.timeout(30_000) });
      return {
        durationMs: Number(durationMs.toFixed(1)),
        cacheHitCount: image.cacheHitCount,
        cacheMissCount: image.cacheMissCount,
        imageSizeBytes: image.sizeBytes,
      };
    };
    const firstPass = await runBuild(1);
    const secondPass = await runBuild(2);
    report.results.buildCache = { firstPass, secondPass };
  } finally {
    await checkout.remove(checkoutKey).catch(() => undefined);
    await rm(buildRoot, { recursive: true, force: true });
    await rm(sourceRoot, { recursive: true, force: true });
  }
}

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
