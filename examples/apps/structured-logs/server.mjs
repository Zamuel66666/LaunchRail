import { createServer } from "node:http";

function logEvent(event, fields = {}) {
  process.stdout.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      service: "launchrail-structured-logs-example",
      event,
      ...fields,
    })}\n`,
  );
}

createServer((request, response) => {
  const path = request.url ?? "/";
  logEvent("http_request", { method: request.method ?? "GET", path });
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      service: "launchrail-structured-logs-example",
      healthy: true,
    }),
  );
}).listen(3000, "0.0.0.0", () => {
  logEvent("server_listening", { port: 3000 });
});
