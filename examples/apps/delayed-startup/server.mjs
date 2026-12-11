import { createServer } from "node:http";

const startupDelayMs = Number(process.env.STARTUP_DELAY_MS ?? 2_000);
const delayMs =
  Number.isSafeInteger(startupDelayMs) && startupDelayMs >= 0 ? startupDelayMs : 2_000;

process.stdout.write(`Delaying listener startup by ${delayMs}ms\n`);

setTimeout(() => {
  createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        service: "launchrail-delayed-startup-example",
        healthy: true,
        startupDelayMs: delayMs,
      }),
    );
    process.stdout.write(`${request.method} ${request.url}\n`);
  }).listen(3000, "0.0.0.0", () =>
    process.stdout.write("Delayed-startup example ready on port 3000\n"),
  );
}, delayMs);
