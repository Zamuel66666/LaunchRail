# Changelog

All notable user-facing changes will be documented here. LaunchRail follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) structure and intends to use Semantic Versioning once runnable milestones are released.

## [Unreleased]

## [0.1.0] - 2026-12-11

### Verification fixes

- Enforced canonical PostgreSQL row lock ordering (`projects` before `deployments` and `active_releases`) across release transitions, promotion, and rollback to eliminate `stop` vs `promote`/`rollback` deadlocks under concurrent operator requests.
- Hid the unfocused keyboard skip link cleanly during scrolled document states and spaced adjacent `Roll back` and `Stop` deployment actions in the operator workspace.
- Normalized GitHub owner/repository names in `benchmark:operations --mode=build-cache` and fixed Playwright mock store contracts (`identityStore.signIn`, `listAuditEvents`, `webhookTrigger.trigger`).
- Fixed signed pushes with mixed-case GitHub owner/repository names failing to match canonical project URLs. Repository identity matching is case-insensitive; branch filters remain case-sensitive. Previously processed unmatched receipts are not retroactively deployed.

- Prevented PostgreSQL idle-connection interruption from crashing API/worker processes through an unhandled pool error. Readiness remains unavailable while database queries fail; reconnection and diagnostics failure are handled safely without logging raw database errors.

- Added a guarded, repeatable physical interruption acceptance command and a recoverable slow-build example. The command owns its test processes, validates scoped Compose targets, preserves volumes, and requires observed in-progress work before injecting a worker fault.

- Updated and digest-pinned demonstration service/example images, added pin regression coverage, and recorded image vulnerability findings and residual risks. The dependency audit and image scan are distinct gates; current upstream images are not claimed vulnerability-free.

- Hardened automatic request logging against path/query and arbitrary-header/body leaks. Bounded webhook raw-byte buffering rejects oversized chunked uploads before completion and correctly covers query-string URLs. Updated outdated security documentation to reflect the implemented pipeline and its remaining trusted-host limitations.

- Removed reconciliation-interval waits between committed deployment stages. Immediate wake-ups retain PostgreSQL authority, strict identifier-only payloads, and durable trace metadata; unavailable publishing falls back to reconciliation without reversing success. Retry requests now wake accepted work immediately too.

- Fixed a retry acknowledgement/history mismatch that crashed the timeline while formatting missing timestamps. Creation and retry now load authoritative history, and failed readback clearly states the deployment was already accepted rather than suggesting another mutation. Verified a real Node retry, non-empty runtime logs, viewer restrictions, and current screenshots.

- Removed a scheduling-dependent deadlock in queue recovery acceptance by explicitly occupying one of two handler slots before duplicate wake-ups. Duplicate-effect, drain, and lease assertions and timeouts are unchanged; no production queue behavior was altered.

- Health checks now tolerate Docker's pre-header connection-reset startup race within the existing deadline. A real Node example that failed before listening now activates with zero startup grace; continuous resets, aborted bodies, and unhealthy HTTP statuses remain failures.

- The keyboard skip link now uses native fragment navigation, correctly moving focus to the main landmark instead of only scrolling. Verified focus transfer in Chromium and checked four public/signed-out pages at desktop and mobile widths with axe-core.

- Preserved request trace context through asynchronous API handlers and durable reconstruction of deployment stages without adding data to queue payloads. Structured completion logs include trace/span IDs. Added real export, secret-canary, collector-failure, and bounded telemetry-drop checks.
- Corrected missing final-outcome metrics for direct stage failures, exhausted work, and health-gated rollback. Metrics are emitted after commit only; replayed or fenced operations do not count, and instrumentation cannot reverse committed state.

- Removed decorative success checkmarks from deployment, health, and activity history so failed outcomes are not visually presented as successful checks. Verified the actual browser styles and automated accessibility checks after the change.

- Rollback now prepares or recreates the previous runtime from its retained image and immutable configuration, then requires fresh health before switching. Durable leases fence stale workers; failed preparation retains the current release, records actionable history, and schedules failed-target cleanup. Added explicit missing-container and paused-container lifecycle fault scenarios.

- Cancelling deployments now converge to `cancelled` after durable leases drain or expire; the terminal transition independently fences live work. Added a real local control-lifecycle acceptance command covering failed-candidate preservation, replacement, rollback, cancellation, and stop.

- Invalid, empty, oversized, or unsupported request bodies retain safe HTTP 400/413/415 responses instead of being reported as internal server errors. Webhook processing failures log fixed codes rather than raw exception payloads.

- Deployment creation now commits a positive initial event sequence, immutable configuration, claim job, and audit record atomically; concurrent verified deliveries remain deduplicated.
- Private BuildKit snapshots preserve readable Git asset permissions for non-root image users. Startup health checks retry connection-refused races within the existing deadline and settle aborted response bodies safely.
- Added a forward-only migration for recording completed source cleanup without permitting source metadata mutation.
- Corrected Linux Traefik networking to reach loopback-only runtime ports, and tightened real routing acceptance to use a loopback-only fixture.
- Isolated queue recovery tests from the live Docker daemon and corrected the deployment benchmark's mutation Origin header.

- Runtime stop/orphan cleanup now verifies every ownership label, reserves time for graceful stop within the Docker command deadline, and treats confirmed concurrent removal as successful cleanup. A Docker outage is never treated as resource absence.
- Added real Docker acceptance for the healthy, failed-health, Node.js, and Python applications built from repository-root contexts.

- Updated Next.js and its lint configuration to 16.3.8, Fastify to 5.12.5, and affected transitive dependencies; the production dependency audit reports zero known vulnerabilities after the update.

- Restored the complete deployment queue path, including runtime-start wake-ups and queue-depth collection through the supported BullMQ queue API.
- Completed the BullMQ tracing bridge so failed/completed jobs do not interrupt consumption; allowlisted trace attributes and events exclude IDs, queue configuration, error text, and arbitrary tracestate.
- Fixed OpenTelemetry initialization, webhook retry persistence, API configuration/types, and active-runtime transition imports exposed by full compilation and service tests.
- Accepted Docker image-store manifest identities while retaining exact BuildKit metadata and inspected-image checks; made output-limit/redaction acceptance independent of warm build caches.
- Verified 304 unit, 14 HTTP integration, 73 PostgreSQL, 15 queue/restart, seven BuildKit, one constrained runtime, and one real Traefik routing acceptance tests, plus application builds and health smoke checks. Release recovery, browser, benchmark, and dependency gates remain open.

### Added

- End-to-end Playwright browser and axe-core WCAG 2.1 AA test suite (`pnpm test:e2e`) covering public routes, keyboard skip-link focus transfer, responsive mobile/desktop overflow checks, unavailable-API/invalid-login feedback, owner project/secret/deployment/webhook workflows, and viewer RBAC boundaries, wired into the CI `browser-e2e` job.
- Operational benchmark runner (`pnpm benchmark:operations`) measuring concurrent build-log queries, duplicate webhook delivery deduplication bursts, and BuildKit layer cache warmth.
- `delayed-startup` and `structured-logs` example applications with Docker runtime integration test coverage.

- Published unedited exact-revision local warm-cache deployment and repeated API-liveness benchmark reports, with service/resource versions, host load, cache methodology, correctness checks, and explicit shared-host/sample-size limitations. Five deployments and all three 1,000-request runs passed; no production-capacity claim is made.

- Added `pnpm acceptance:dashboard` to evaluate all versioned Prometheus dashboard targets and verify live API/worker scrapes, recent heartbeat, and recorded activation. Added rollback preparation outcome and duration panels; validated all seven starter alert rules against real Prometheus.

- Added `pnpm setup:local` to generate private local credentials, prepare proxy configuration, and provision the pinned constrained BuildKit daemon in the worker's isolated Docker configuration.

- Pinned Traefik file-provider routing with collision-resistant deployment hostnames, atomic private route files, bounded targets, stale-file reconciliation, and real proxy acceptance coverage.
- Added a loopback-only HTTP health-check adapter with strict path, port, timeout bounds, and worker runtime-completion gating.
- Completed the routing milestone with persisted preview-route ownership, restart reconciliation, organization fencing, promotion preservation, and terminal cleanup.
- Added authenticated, idempotent deployment stop control alongside promotion, cancellation, health history, and event history APIs.
- Added transactional rollback from the active release to the latest superseded release, including pointer switching, ordered events, and audit records.
- Added authenticated retry creation for terminal failed deployments, preserving the original source revision and linking the retry lineage.
- Added bounded organization/project deployment history reads for timeline consumers.
- Added a basic project-workspace deployment timeline backed by the deployment history API.
- Added deployment-scoped audit-history filtering and owner/admin audit presentation in the project timeline.
- Added retry actions for terminal failed deployments directly in the project timeline.
- Added an active-release stop action to the project timeline.
- Added per-deployment health attempt history to the project workspace.
- Added durable failure recording for health timeouts, invalid responses, and unhealthy HTTP statuses before candidate promotion.
- Added startup grace and unhealthy candidate behavior to deployment lifecycle documentation.
- Added health-failure acceptance proving the previous active preview route remains in place and interrupted startup grace removes the unpromoted candidate without running a health probe.
- Added confirmed cancel, stop, and rollback actions plus client-safe conflict feedback to the project deployment timeline.
- Added on-demand recorded deployment activity to the project timeline.
- Added worker-driven promotion after a successful bounded health check, preserving the atomic promotion path and idempotent command record.
- Added shared GitHub webhook signature verification and strict push-event parsing contracts.
- Added organization-scoped webhook delivery persistence with provider/delivery deduplication.
- Added an optional authenticated GitHub webhook ingestion endpoint bound to a configured organization.
- Added a low-cardinality Prometheus-compatible API request counter endpoint.
- Added a deduplicated webhook deployment-trigger hook for verified GitHub pushes.
- Verified matching GitHub pushes now publish their durable deployment-claim wake-up immediately, with worker reconciliation retained as a Redis-failure fallback.
- Added durable GitHub delivery processing outcomes, normalized retry payloads, and operator retry controls.
- Made retried webhook events reuse their original per-project deployment instead of creating duplicate deployment history.
- Added authenticated, organization-scoped webhook delivery history and retry presentation in the project workspace.
- Added bounded Prometheus histograms and gauges for API latency, webhook outcomes, worker load, health checks, and runtime handoffs.
- Added an optional loopback-only Prometheus/Grafana Compose overlay with provisioned dashboard and data source.
- Preserved exact raw webhook request bytes during API parsing for signature verification.
- Verified pushes now create deployment snapshots for matching configured projects and branches.
- Unsupported GitHub event types are rejected deterministically after signature verification.
- Newly created webhook deployments now begin with an immutable queued lifecycle event.
- Added API request correlation IDs and route-template labels to request metrics.
- Added worker process uptime and resident-memory metrics to the health server.
- Added worker reconciliation, dispatch, recovery, and dead-letter counters to the Prometheus metrics endpoint.
- Blank optional GitHub webhook values in local configuration now correctly disable webhook ingestion.
- Added worker inventory and ownership-verified cleanup for orphaned or terminal LaunchRail runtime containers, preserving containers protected by unexpired runtime leases.
- Persisted runtime cleanup completion/failure state and exposed bounded orphan-cleanup metrics and warning logs for later reconciliation.
- Added authenticated exact-commit deployment creation for deployment controllers with database-authoritative claim creation and queue reconciliation fallback.
- Added organization-scoped, sequence-ordered API access to retained build output and lazy build-log viewing in the project deployment timeline.
- Added the dependency-free loopback API liveness benchmark command and a public release readiness checklist.
- Added 24-hour, lease-aware cleanup for abandoned source-checkout and private build-context staging directories.
- Added lease-aware removal and PostgreSQL cleanup markers for completed source-checkout directories.
- Added organization-authorized recent runtime log tails through a shared-secret API-to-worker endpoint.
- Added 24-hour cleanup for unreferenced LaunchRail images while protecting database-recorded images and live build leases.
- Added optional OpenTelemetry OTLP/HTTP export with W3C request spans, BullMQ producer/consumer propagation, worker processing spans, and bounded reconciliation spans.
- Added recovery cleanup for stale, interrupted Traefik route-file writes with bounded-age checks and separate metrics.
- Added an in-app demo walkthrough covering prerequisites, the exact-revision release flow, and explicit product boundaries.
- Added an opt-in exact-SHA deployment benchmark that records request-to-healthy-release latency without exposing its session cookie.
- Builds now bootstrap the explicitly configured Buildx builder before work, allowing recovery of a stopped node without selecting or creating a different builder.
- Improved confirmation-dialog labels and Escape-key dismissal, and honored reduced-motion preferences.
- Instrumented API and worker readiness outcomes with bounded metrics.
- Worker readiness now rechecks PostgreSQL and Redis on an isolated bounded probe connection, without interfering with BullMQ's blocking consumer.
- Route restoration failures no longer abort a reconciliation pass before it republishes durable deployment work.
- Both benchmark scripts now accept IPv6 loopback origins while continuing to reject non-loopback targets.
- Confirmation flows now restore keyboard focus to their trigger or a stable contextual fallback after dismissal.
- Resource-recovery inventory failures are now isolated from durable wake-up dispatch and retried on the next reconciliation pass.
- Added bounded worker metrics for queue depth by state, queue wait, job processing duration/outcome, and active queue handlers, with Grafana panels and integration coverage.
- Added separate durable deployment-job outcome and processing-duration metrics so scheduled retries and dead letters are not confused with successful queue-handler execution.
- Added privacy-safe BuildKit cache-hit and cache-miss step histograms, excluding recovered/adopted builds to avoid double-counting.
- Added bounded runtime start/stop and preview-route apply/reconciliation timings plus a Prometheus-computable worker heartbeat-age gauge and dashboard panels.
- Route adapter exceptions now persist a fixed operator-safe failure message rather than arbitrary thrown text.
- Worker readiness now checks Docker daemon access and bootstraps only the configured Buildx builder, with a heartbeat-interval cache to bound probe work.
- Reconciliation now fails an active deployment when healthy Docker inventory confirms its managed runtime is missing, while protecting live runtime leases and clearing stale route intent atomically.
- Worker telemetry now includes build/runtime-cleanup timings, queue retry/timeout and health-grace exhaustion counters, orphan and route-repair snapshots, plus starter Prometheus alerts for actionable local operations.
- Worker configuration now rejects health-grace/runtime budgets that cannot fit inside the durable job timeout.
- The guided demo now includes a first-run checklist and explicit product limits, and the web app provides a keyboard skip link to main content.
- The guarded deployment benchmark now reports event-derived stage intervals and median/p95 summaries across explicitly opted-in sequential runs, with each run's mutating side effects visible.
- API and worker PostgreSQL adapter calls now emit bounded method-level spans without SQL statements or bind parameters.
- API and worker metrics now include deployment final-outcome totals and lifecycle duration histograms, with hourly dashboard panels.
- Benchmark reports now capture the LaunchRail commit when available and the host operating system, CPU model/count, and memory automatically.

- Plain-language product scope, target users, core workflow, success criteria, and explicit non-goals.
- Initial architecture for the web application, API, worker, persistence, queue, build/runtime, routing, and observability boundaries.
- Architecture decision records for the modular monolith and selected technology stack.
- Deployment lifecycle with explicit states, valid transitions, activation, cancellation, rollback, retry, and recovery rules.
- Initial security policy and threat model covering privileged build/runtime operations.
- Phased roadmap, contributor workflow, validation strategy, observability plan, and benchmark methodology.
- Runnable pnpm workspace with Next.js web, Fastify API, worker, and shared packages.
- Process health endpoints and deterministic health-contract tests for every application.
- Runtime-validated service configuration with safe production credential guards.
- Structured redacted logger foundation for API and worker processes.
- Local PostgreSQL 18 and Redis 8 Compose services with persistence and health checks.
- Pinned formatting, linting, type checking, unit, integration, build, and smoke-test commands.
- GitHub Actions quality and real development-service health verification.
- Apache 2.0 license and licensing architecture decision.
- Recruiter-readable web foundation page and milestone screenshot.
- Organization-owned PostgreSQL schema for identity, projects, deployments, events, logs, runtime records, encrypted-variable metadata, webhook deliveries, and audit history.
- Reviewable Drizzle migrations and an immutable deployment source/configuration snapshot guard.
- Framework-independent domain and application packages with an exhaustive fourteen-state deployment transition map.
- Transactional PostgreSQL transition and promotion operations with row locking, ordered events, audit records, idempotent replay, and tenant-scoped lookup.
- Disposable-PostgreSQL CI coverage for clean migrations, constraints, rollback, failed-candidate preservation, and concurrent promotion.
- Scrypt password credentials, one-time first-owner bootstrap, and disabled-user support.
- Hashed opaque sessions with absolute and rolling idle expiration plus explicit revocation.
- Shared owner/admin/developer/viewer authorization policy and organization-scoped identity adapter.
- Fastify sign-in, sign-out, session, organization, membership, role-update, and audit-history endpoints.
- Strict mutation-origin enforcement, HttpOnly/SameSite cookies, production Secure cookies, security headers, bounded bodies, and sign-in throttling.
- Responsive Next.js sign-in and active-session experience.
- Real-PostgreSQL tests for every role, every protected cross-organization path, membership conflicts, token storage, and audit outcomes.
- Organization-scoped project create, list, detail, optimistic update, and soft-archive APIs with audited writes and cross-organization concealment.
- Canonical GitHub HTTPS repository normalization with safe branch, Dockerfile, health-check, and bounded runtime configuration.
- AES-256-GCM environment-variable encryption with fresh nonces, authentication tags, versioned keys, and organization/project/name-bound authenticated context.
- Write-only secret APIs that expose only environment-variable names and timestamps to owner/admin users.
- Project archival that purges encrypted variables, preserves terminal deployment history, and rejects active or in-flight projects.
- Responsive project workspace with organization selection, accessible state handling, role-aware controls, optimistic-conflict feedback, and archive confirmation.
- Structured logger redaction for secret values, passwords, authorization/cookie data, and secret-keyring fields.
- Strict `deployment.claim` version 1 runtime contract containing only an opaque durable work-item ID, with deterministic colon-free BullMQ and transition keys.
- PostgreSQL-authoritative deployment work items with attempts, due times, exclusive expiring leases, fencing tokens, safe retry/dead-letter details, and constrained lifecycle states.
- Durable worker heartbeat records covering startup, readiness, bounded draining, and stopped state.
- BullMQ at-least-once wake-up delivery with PostgreSQL-managed deterministic capped exponential backoff, bounded job timeouts, reconciliation of missing/due/expired work, and graceful shutdown.
- Idempotent worker claims that advance eligible deployments from `queued` to `cloning` once even when Redis delivery is duplicated or the worker restarts.
- Unit tests plus disposable PostgreSQL/Redis integration suites for contract validation, duplicate consumption, retry exhaustion, timeout, lease fencing, dead letters, reconciliation, heartbeat freshness, graceful shutdown, and restart recovery.
- Typed repository-provider and checkout ports, a source-preparation use case, and a versioned deployment source-snapshot bridge that keeps the immutable resolved commit separate from requested source metadata.
- Fixed-origin public GitHub revision resolution with no redirects/authentication, bounded responses and trees, exact commit/tree validation, and safe permanent/transient failure categories.
- An isolated exact-SHA Git checkout adapter with ambient configuration/credentials disabled, bounded process output/time/disk use, process-group cancellation, and staging cleanup.
- Post-checkout commit/tree/blob verification, file/byte/path/depth limits, special-file and LFS rejection, full symlink containment, and contained non-empty Dockerfile hashing.
- Immutable portable source-preparation records plus the identifier-only `deployment.prepare_source` work item, lease-fenced `cloning` to `building` completion, atomic source-failure handling, and missing/expired-work reconciliation.
- Restart-safe checkout adoption and a disposable PostgreSQL/Redis recovery test that proves duplicate claim/source wake-ups produce one preparation and exactly the expected deployment history.
- Durable `deployment.build` work items with PostgreSQL-authoritative leases, lease-fenced bounded build logs, immutable local image artifacts, and atomic `building` to `deploying` completion.
- Private sealed build-context snapshots, constrained BuildKit execution, stable local image adoption, safe process-tree cancellation, and source-checkout cleanup.
- Pinned BuildKit CI acceptance coverage for healthy/failing builds, cache reuse, log redaction, deadline/cancellation, output limits, and cleanup.
- Durable runtime-start work with lease fencing, immutable image-to-runtime handoff, one runtime instance per deployment, retries/dead letters, and `deploying` to `health_checking` completion.
- Restricted Docker lifecycle adapter with label-verified adoption, loopback-only dynamic ports, least privilege, resource limits, bounded runtime log reads, and explicit stop/removal.
- Real Docker CI acceptance for create/adopt/policy-inspection/stop/removal, alongside PostgreSQL/Redis runtime-handoff recovery coverage.

### Changed

- Upgraded Next.js (`16.5.1`), `eslint-config-next` (`16.5.1`), Zod (`4.6.7`), Fastify (`5.12.9`), `@fastify/rate-limit` (`11.3.0`), and transitive `fast-uri`/`ip-address` overrides; `pnpm audit --prod` reports zero known vulnerabilities on the current lockfile.

### Current limitations

- Single-host local design only: LaunchRail runs against one local Docker/BuildKit/PostgreSQL/Redis/Traefik stack and is not production-ready, high-availability, or safe for hostile multi-tenant workloads.
- Authentication is local-password only and does not include password recovery, invitations, MFA, SSO, or remote session revocation UI.
- Source resolution uses unauthenticated public GitHub REST API requests (subject to GitHub's 60 requests/hour unauthenticated IP rate limit) and does not support private repositories, Git LFS, or submodules.
- Encrypted project variables are bound to the workspace envelope without automated key re-encryption during rotation, and the Phase 4 migration rejects legacy unauthenticated environment-variable rows unless re-entered.
- The operator web console polls timeline state on an interval rather than streaming SSE events, and runtime logs inspect the bounded tail of a retained or running container on demand.
- Process health (`/health`) reports liveness rather than queue/dependency readiness (`/ready`), and source checkout limits use bounded filesystem scans rather than kernel disk quotas.

[Unreleased]: https://github.com/Zamuel66666/LaunchRail/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Zamuel66666/LaunchRail/releases/tag/v0.1.0
