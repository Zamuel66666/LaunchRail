import { createHmac } from "node:crypto";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";

import { expect, it } from "vitest";

const execute = promisify(execFile);

it("measures concurrent log queries and duplicate-webhook deduplication without leaking secrets", async () => {
  const organizationId = "00000000-0000-4000-8000-000000000001";
  const deploymentId = "00000000-0000-4000-8000-000000000002";
  const cookie = `launchrail_session=${"a".repeat(43)}`;
  const secret = "benchmark-operations-signing-secret";
  const seenDeliveries = new Set<string>();

  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.method === "GET" && request.url?.includes("/build-logs")) {
      if (request.headers.cookie !== cookie || request.headers.origin !== "http://localhost:3100") {
        response.writeHead(403).end("{}");
        return;
      }
      response.end(
        JSON.stringify({
          logs: [
            { sequence: 1, stream: "stdout", content: "step 1\n" },
            { sequence: 2, stream: "stdout", content: "step 2\n" },
          ],
        }),
      );
      return;
    }
    if (request.method === "POST" && request.url === "/v1/webhooks/github") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const raw = Buffer.concat(chunks);
      const expectedSig = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
      expect(request.headers["x-hub-signature-256"]).toBe(expectedSig);
      const deliveryId = String(request.headers["x-github-delivery"]);
      const first = !seenDeliveries.has(deliveryId);
      seenDeliveries.add(deliveryId);
      response.writeHead(first ? 202 : 200).end(JSON.stringify({ duplicate: !first }));
      return;
    }
    response.writeHead(404).end("{}");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Missing server port");
  try {
    const result = await execute(
      process.execPath,
      [
        "scripts/benchmark-operations.mjs",
        "--mode=all",
        "--requests=5",
        "--concurrency=2",
        "--warmup=1",
      ],
      {
        env: {
          ...process.env,
          WEB_ORIGIN: "http://localhost:3100",
          LAUNCHRAIL_BENCHMARK_API_URL: `http://127.0.0.1:${address.port}`,
          LAUNCHRAIL_BENCHMARK_ORGANIZATION_ID: organizationId,
          LAUNCHRAIL_BENCHMARK_DEPLOYMENT_ID: deploymentId,
          LAUNCHRAIL_BENCHMARK_SESSION_COOKIE: cookie,
          LAUNCHRAIL_BENCHMARK_ALLOW_RELEASE_MUTATION: "I_UNDERSTAND_THIS_CREATES_A_DEPLOYMENT",
          GITHUB_WEBHOOK_SECRET: secret,
          LAUNCHRAIL_BENCHMARK_REPOSITORY_OWNER: "Zamuel66666",
          LAUNCHRAIL_BENCHMARK_REPOSITORY_NAME: "LaunchRail",
          LAUNCHRAIL_BENCHMARK_SOURCE_REVISION: "a".repeat(40),
        },
      },
    );
    expect(result.stdout).not.toContain(cookie);
    expect(result.stdout).not.toContain(secret);
    const report = JSON.parse(result.stdout);
    expect(report.results.logs.invalidOrFailedResponses).toBe(0);
    expect(report.results.logs.requests).toBe(5);
    expect(report.results.webhooks.accepted202).toBe(1);
    expect(report.results.webhooks.deduplicated200).toBe(4);
    expect(report.results.webhooks.invalidOrFailedResponses).toBe(0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
