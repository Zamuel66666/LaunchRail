# LaunchRail roadmap

## How to read this roadmap

The roadmap reports verified repository state, not aspirations as completed features. A phase moves to **Available** only when its acceptance criteria are implemented, tested, documented, and reproducible from a clean setup. Work may be split across several focused development sessions.

## Current status

### Available

- **Phase 0 — Product definition:** scope, users, non-goals, architecture, data-model outline, deployment state model, threat model, technology decisions, and delivery plan.
- **Phase 1 — Repository foundation:** runnable pnpm workspace, web/API/worker health endpoints, shared configuration, PostgreSQL, Redis, Docker Compose, tests, builds, CI, and open-source license.
- **Phase 2 — Domain model and persistence:** organization-owned records, generated migrations, immutable deployment snapshots, centrally validated state transitions, transactional events, idempotency, and atomic active-release promotion.
- **Phase 3 — Authentication and authorization:** bootstrapped owners, password verification, secure opaque sessions, organization roles, hardened requests, audited membership changes, and sign-in UI.
- **Phase 4 — Project management:** validated organization-scoped project configuration, encrypted environment variables, optimistic archival, audited APIs, and a permission-aware project UI.
- **Phase 5 — Queue and worker foundation:** strict identifier-only wake-ups, PostgreSQL-authoritative attempts/leases/dead letters, restart reconciliation, operational heartbeats, and bounded graceful draining.
- **Phase 6 — Repository preparation:** public GitHub revision verification, isolated exact-SHA checkout, source limits and containment, immutable preparation metadata, and restart-safe source jobs.
- **Phase 7 — Build pipeline:** constrained BuildKit execution, immutable image identity, bounded redacted logs, cancellation, cleanup, build-failure handling, and clean-CI acceptance proof.
- **Phase 8 — Runtime deployment:** restricted idempotent Docker lifecycle, durable runtime handoff, bounded log reads, and clean-CI lifecycle acceptance.
- **Phase 9 — Routing and preview URLs:** organization-scoped preview records, atomic Traefik file updates, and real loopback-only proxy acceptance.

### In progress

- **Phase 10 — Health checks and activation:** health outcomes, prior-route preservation, and interrupted-grace cleanup are implemented; release acceptance is underway.
- **Phase 11 — Deployment controls:** API controls, retry lineage, timeline history, confirmations, actionable browser feedback, and deployment-scoped operator audit history are implemented. Durable rollback now prepares retained runtimes and requires fresh health before switching; broader race/failure-injection acceptance remains.
- **Phase 12 — GitHub webhooks:** verified signed pushes persist normalized retry data, idempotently create deployments, publish wake-ups, expose processing outcomes, and support scoped operator retry; release acceptance is underway.
- **Phase 13 — Observability:** route-level metrics, lifecycle/health metrics, a local dashboard, bounded API database and worker database/Redis readiness, W3C API request spans, and queue-to-worker trace propagation with OTLP/HTTP export are implemented; independent verification and remote aggregation remain.
- **Phase 14 — Failure recovery:** reconciliation inventories managed Docker containers and BuildKit images, protects active resources with durable leases/records, prunes unreferenced images and stale source/build/proxy staging files after 24 hours, and removes completed source checkouts after source/build leases end; builds now bootstrap the explicitly configured Buildx builder, while daemon/container-loss recovery, broad interruption coverage, and independent verification remain.
- **Phase 15 — User experience and accessibility:** operators can start a deployment for an exact commit SHA and inspect retained build output plus an on-demand bounded runtime log tail in the project timeline; a guided `/demo` walkthrough is available, while onboarding polish and independent accessibility/user-flow verification remain.
- **Phase 16 — Benchmarks and public release:** bounded loopback API liveness and explicitly opted-in end-to-end deployment benchmark scripts plus a public release checklist are available; measured results and clean-release evidence remain.

### Planned later

- Remaining exit-gate work listed in Phases 10–16 below.

### Not currently planned

- Kubernetes, multi-region deployments, billing, public multi-tenant hosting, enterprise SSO, multiple cloud providers, a custom runtime, AI recommendations, mobile apps, and a plugin marketplace.

## Release path

Tagged releases are created only for meaningful runnable milestones:

| Target   | Demonstrable outcome                                                                  |
| -------- | ------------------------------------------------------------------------------------- |
| `v0.1.0` | Local environment, authentication, and project management work from a clean setup.    |
| `v0.2.0` | A background worker clones repositories and builds images with live progress.         |
| `v0.3.0` | Built applications run behind generated local preview URLs.                           |
| `v0.4.0` | Health-checked activation preserves healthy releases and supports rollback.           |
| `v0.5.0` | Verified GitHub push webhooks safely trigger deployments.                             |
| `v1.0.0` | The complete local demonstration is stable, documented, observable, and reproducible. |

Versions and contents may change as implementation evidence becomes available. Phase 0 itself is not tagged because it has no runnable product.

## Phase details

### Phase 0 — Product definition

**Status:** Available

Delivered:

- Recruiter-readable product explanation and honest current status.
- Target users, workflow, product principles, success criteria, and non-goals.
- Modular-monolith architecture, infrastructure boundaries, and initial data model.
- Explicit deployment states, transitions, invariants, activation, cancellation, rollback, and recovery design.
- Initial security policy and threat model.
- Accepted ADRs for the application stack, persistence/jobs, and deployment infrastructure.
- Contribution, development, testing, observability, and benchmark guidance.

Exit evidence: documentation link/format validation and review against the Phase 0 acceptance criteria.

### Phase 1 — Repository foundation

**Status:** Available

Delivered:

- pnpm workspace with `apps/web`, `apps/api`, `apps/worker`, and shared packages.
- Apache 2.0 license and recorded licensing decision.
- Next.js web foundation plus Fastify and worker health servers.
- Shared health contracts, validated configuration, and redacted structured logger setup.
- Loopback-only PostgreSQL and Redis Compose services with persistent volumes and health checks.
- Pinned Node.js, pnpm, TypeScript, formatting, ESLint, Vitest, build, and smoke-test tooling.
- GitHub Actions jobs for code quality, application health, and real PostgreSQL/Redis health.
- Clean-setup, configuration, health, verification, and cleanup instructions.

Exit evidence: frozen install, format/lint/type/unit/integration/build checks, all application health smoke tests, valid Compose model, published image manifests, and green GitHub Actions service health checks.

### Phase 2 — Domain model and persistence

**Status:** Available

Delivered:

- Organization-scoped users, memberships, projects, deployments, events, build logs, runtime instances, encrypted-variable metadata, webhook deliveries, and audit events.
- Generated Drizzle migrations with database constraints for ownership, ordered records, failure details, health-gated releases, and one active release per project.
- Immutable source and configuration snapshots protected by a PostgreSQL trigger.
- Framework-independent domain and application packages with one exhaustive transition map.
- PostgreSQL transition adapter with row locks, command idempotency, ordered events, audit records, and transactional failure rollback.
- Healthy promotion transaction that serializes on the project and atomically supersedes the prior release.

Exit evidence: clean migrations and real-PostgreSQL integration tests in GitHub Actions prove tenant ownership, snapshot immutability, atomic state/event writes, replay behavior, failed-candidate preservation, and concurrent single-release promotion.

### Phase 3 — Authentication and authorization

**Status:** Available

Delivered:

- One-time first-owner bootstrap with scrypt password hashing and no secret output.
- Cryptographically random opaque sessions stored only as SHA-256 hashes, with absolute and rolling idle expiry plus revocation.
- Owner, admin, developer, and viewer permission matrices shared by the API and session principals.
- Authenticated organization, membership, role-change, and audit-history endpoints with cross-organization concealment.
- Strict mutation-origin validation, HttpOnly SameSite cookies, production Secure cookies, bounded request bodies, security headers, and sign-in rate limiting.
- Audit records for bootstrap, accepted/rejected sign-in, sign-out, and membership role changes.
- Responsive sign-in/session UI with accessible controls and clear unavailable-service feedback.

Exit evidence: exhaustive domain policy tests and real-PostgreSQL API integration tests cover every role, every protected cross-organization route, privileged role changes, final-owner protection, session hashing/revocation, request hardening, and generic credential failures.

### Phase 4 — Project management

**Status:** Available

Delivered:

- Organization-scoped project creation, listing, detail, optimistic update, and soft archival with audited writes and cross-organization concealment.
- Canonical public `github.com` HTTPS repository input and strict branch, relative Dockerfile path, origin-only health path, port, and runtime-resource bounds.
- AES-256-GCM environment-variable encryption with a fresh nonce and authentication tag, versioned keyring, and authenticated context bound to organization, project, and variable name.
- Write-only environment-variable values; owner/admin users can manage secrets and read names/timestamps, developers can create/update projects, and viewers can read project configuration.
- Soft archival that hides projects, purges their secrets, preserves terminal deployment history, and rejects projects with an active release or non-terminal deployment.
- Responsive project workspace with organization selection, loading/empty/error states, optimistic-conflict feedback, confirmation for archival, and role-aware controls.

Exit evidence: domain/cipher tests exercise malicious inputs, authenticated-encryption tampering and key rotation; Fastify tests cover route schemas, secret response boundaries, and role behavior; clean PostgreSQL tests cover organization scope, concurrency, audit records, archival, secret purging, and history preservation; production builds and browser verification exercise the project workflow.

### Phase 5 — Queue and worker foundation

**Status:** Available

Delivered:

- Strict runtime-validated `deployment.claim` version 1 contract containing only an opaque PostgreSQL work-item ID, plus deterministic BullMQ and transition idempotency keys.
- PostgreSQL work items with constrained statuses, attempts, due times, exclusive expiring leases, fencing tokens, safe failure details, dead-letter timestamps, and worker heartbeats.
- BullMQ used as an at-least-once wake-up channel while workers re-read PostgreSQL ownership and state before acting.
- Deterministic capped exponential backoff, bounded job execution, durable retry exhaustion, and PostgreSQL-authoritative dead-letter handling.
- Reconciliation for missing queued work, due work absent from Redis, and expired leases, without claiming exactly-once delivery.
- Best-effort immediate stage wake-ups after committed completion, scoped to the eligible next PostgreSQL work item. Creation and retry also wake accepted work immediately; publisher failure preserves acceptance and leaves periodic reconciliation as the recovery path. Regression coverage includes stale/foreign/future work, cancellation, shutdown, and failed diagnostics.
- An atomic, lease-fenced `queued` to `cloning` transition plus work-item completion, periodic operational heartbeat, and bounded graceful shutdown that stops new claims before draining active work.

Exit evidence: [GitHub Actions run 31408251857](https://github.com/Zamuel66666/LaunchRail/actions/runs/31408251857) passed the strict-contract and worker unit checks, clean PostgreSQL migrations and transaction tests, and the disposable PostgreSQL/Redis suite for duplicate delivery, retries, timeout, fencing, dead letters, missing/expired work, operational heartbeats, graceful draining, and restart behavior. Duplicate jobs preserve authoritative state and append the demonstrated claim transition once.

### Phase 6 — Repository preparation

**Status:** Available

Delivered:

- Typed repository-provider and checkout ports plus an application use case that preserves requested revision, resolved commit, tree identity, and versioned deployment source snapshot separately.
- A fixed-origin, public-only GitHub adapter that rejects redirects and authentication, bounds response bodies and recursive trees, resolves branch/tag/SHA-shaped references to an exact commit, and rejects truncated, malformed, unsupported, or oversized source metadata.
- An isolated Git checkout adapter that uses argument arrays rather than a shell, disables ambient credentials/configuration/hooks/smudge/submodules, fetches only the verified SHA, enforces process output/time/disk bounds, and terminates the full process group on cancellation.
- A post-checkout manifest that verifies commit/tree/blob integrity; bounds file count, bytes, path bytes, depth, and individual files; rejects special files, LFS pointers, and unsafe symlinks; and proves the configured Dockerfile resolves to a contained, non-empty regular file with a stored SHA-256 digest.
- A second identifier-only `deployment.prepare_source` work item with PostgreSQL-authoritative leases, retries, permanent source failures, and reconciliation. Successful preparation atomically stores immutable portable metadata, advances `cloning` to `building`, and completes the work item; terminal failure atomically records `build_failed` without changing an active release.
- Crash-safe checkout adoption that revalidates the trusted marker and complete manifest before reuse, with staging cleanup on ordinary failure and abort paths.

Exit evidence: [GitHub Actions run 31414001234](https://github.com/Zamuel66666/LaunchRail/actions/runs/31414001234) passed formatting, documentation, lint, types, 250 unit tests, ordinary integration/build/health checks, clean PostgreSQL migrations and transaction tests, and the disposable PostgreSQL/Redis restart suite. Deterministic fake-HTTP and local real-Git fixtures cover revision races, malformed/oversized provider responses, hostile Git configuration, command injection, output/time/disk limits, process-tree cancellation, blob/tree mismatches, symlink escapes, special files, LFS pointers, Dockerfile failures, checkout tampering/adoption, duplicate delivery, lease fencing, retry/dead-letter behavior, and worker restart from claim through `building` without contacting external GitHub during CI.

### Phase 7 — Build pipeline

**Status:** Available

Constrained BuildKit execution creates a private verified context snapshot, builds a stable labeled local image, persists immutable image metadata and bounded redacted logs, and advances `building` to `deploying` under a fenced lease. The worker adopts a verified image after a retry, cleans consumed source checkouts, and records terminal build failures as `build_failed`.

Delivered:

- A typed image-builder port and constrained Buildx adapter that runs argument-based commands with isolated Docker client state, bounded output, deterministic log redaction, deadlines, process-group cancellation, verified image inspection, and exact owned-image removal.
- Stable identity labels and a local image marker that let a retry adopt only an image matching the deployment, source/tree/context/Dockerfile digests, platform, and worker work item.
- Private source snapshots that re-hash their canonical manifest and Dockerfile before build, reject changed source, remove sealed read-only directories safely, and restrict Dockerfile frontends to the frontend bundled with the pinned BuildKit daemon.
- A `deployment.build` work item with PostgreSQL leases, retry/dead-letter handling, bounded lease-fenced logs, immutable artifact records, reconciliation, and an atomic `building` to `deploying` transition.

Exit evidence: [GitHub Actions run 34689195299](https://github.com/Zamuel66666/LaunchRail/actions/runs/34689195299) passed formatting, documentation, lint, types, unit/integration/build/health checks, clean PostgreSQL migrations and worker recovery, plus a real pinned BuildKit acceptance suite. The BuildKit suite verifies healthy and failed Dockerfiles, cache reuse, redaction, adapter deadline, worker cancellation, raw-output limits, stable image adoption, source-seal failures, and cleanup.

Exit gate: healthy/failing applications exercise success, failure, timeout, cancellation, cache, redaction, output limits, source-seal validation, and cleanup against a pinned constrained BuildKit daemon in CI.

### Phase 8 — Runtime deployment

**Status:** Available

Delivered:

- A restricted Docker runtime adapter with private client state, argument-only commands, deadlines/output bounds, stable ownership labels, and exact-label adoption after duplicate delivery or worker restart.
- Loopback-only dynamic port publication, non-root execution, dropped capabilities, no-new-privileges, process/memory/CPU limits, optional read-only roots, isolated tmpfs, bounded timestamped log reads, and controlled stop/removal.
- A durable `deployment.start_runtime` work item that loads only immutable image/project metadata, lease-fences runtime start, records one runtime instance, and advances `deploying` to `health_checking`; retries and terminal runtime failures remain PostgreSQL-authoritative.
- A migration that constrains runtime instance ownership to one deployment plus real PostgreSQL recovery coverage and a real Docker lifecycle acceptance test in CI.

Exit evidence: [GitHub Actions run 34690600740](https://github.com/Zamuel66666/LaunchRail/actions/runs/34690600740) passed formatting, docs, lint, types, unit/integration/build/health checks, clean PostgreSQL/Redis recovery, constrained BuildKit acceptance, and a real Docker lifecycle test that inspects resource policy and proves create/adopt/stop/removal.

### Phase 9 — Routing and preview URLs

**Status:** Available

Add collision-resistant hostnames, Traefik route registration/removal/restoration, and observed-state reconciliation.

Delivered:

- A pinned Traefik file-provider adapter with exact deployment-bound localhost hostnames, private atomic writes, safe removal, and stale-file reconciliation.
- A real Traefik acceptance path that proves a generated preview route reaches only the loopback-published host port.

Exit evidence: [GitHub Actions run 34771181289](https://github.com/Zamuel66666/LaunchRail/actions/runs/34771181289). Worker restart restoration reads persisted route ownership with organization-fenced joins and terminal cleanup.

Exit gate: local preview routing works after proxy/worker restart and cannot cross project or organization boundaries.

### Phase 10 — Health checks and activation

**Status:** Available

Delivered:

- Bounded loopback-only HTTP checks with strict path, port, timeout, pre-header connection-reset retries within deadline, and response validation; durable attempts distinguish timeout, invalid response, unhealthy status, and passing status.
- Configurable startup grace, worker-driven promotion only after a passing check, and terminal candidate cleanup/failure when checks do not pass.
- Transactional failure coverage proving an unhealthy candidate leaves the prior active release and preview route untouched; interruption during startup grace cleans up the candidate without probing or promoting it.
- On-demand deployment-health history in the workspace with response status, duration, timestamp, and loading/empty/error states.

Exit evidence: verified across `pnpm acceptance:lifecycle` and real runtime/example integration tests (`delayed-startup`, `structured-logs`, `unhealthy`, `healthy`) against clean revision `313ab33` ([CI run 48784012674](https://github.com/Zamuel66666/LaunchRail/actions/runs/48784012674)).

### Phase 11 — Deployment controls

**Status:** Available

Organization-scoped deployment listing/event history, idempotent promotion, cancellation, stop controls, health-gated transactional rollback, authenticated retry creation, and a recruiter-readable timeline are available with canonical PostgreSQL row lock ordering (`7cb2497`), permission checks, and bounded inputs. Browser controls require confirmation, surface actionable client-safe errors, and reveal recorded activity and owner/admin audit actions on demand.

Exit evidence: verified via concurrent `promote`/`stop`/`rollback`/`cancel` integration tests (`7cb2497`), missing/paused rollback fault reports (`rollback-missing-313ab33.json`, `rollback-paused-313ab33.json`), and Playwright operator/viewer E2E checks.

### Phase 12 — GitHub webhooks

**Status:** Available

Signature verification, strict push-event parsing, case-insensitive owner/repository matching (`fbf749e`), safe wildcard branch filtering, organization-scoped delivery persistence with provider/delivery deduplication, and configured-organization API ingestion create queued deployments for matching project branches and publish immediate durable wake-ups.

Exit evidence: full signed webhook matrix (`401` invalid signature, `400` unsupported event, `413` oversized body, `202` branch mismatch ignored, `202` mixed-case push -> active release & HTTP 200 preview, `200` duplicate replay, delivery history/retry) verified against clean clone `313ab33`.

### Phase 13 — Observability

**Status:** Available

Structured JSON logs (redacting sensitive headers/paths/queries), `/health` and dependency-checked `/ready` endpoints, Prometheus `/metrics`, W3C OTLP/HTTP trace context propagation across HTTP -> BullMQ -> Worker -> PostgreSQL stages, loopback Compose Prometheus/Grafana overlay (`compose.observability.yaml`), and `7` starter alert rules (`ops/observability/launchrail-alerts.yml`).

Exit evidence: verified on clean `313ab33` via `acceptance-collector.mjs` (`134` payloads, `2,220` spans, `0` secret leaks, `2` forced `503` failures recovered, `12` cross-service correlated trace IDs), `promtool check rules`, `pnpm acceptance:dashboard` (`39` query checks passed), and live Grafana `13.2.3` dashboard rendering (`operations-dashboard.png`).

### Phase 14 — Failure recovery

**Status:** Available

Guarded physical interruption recovery (`pnpm acceptance:interruptions`) and worker reconciliation across managed Docker containers, BuildKit images/stages, Traefik dynamic route files, missing active containers, and Postgres/Redis outages.

Exit evidence: clean-clone physical matrix passed `39` checks on `313ab33` ([`interruptions-313ab33.json`](docs/acceptance/interruptions-313ab33.json)) against a cold BuildKit `v0.34.0` daemon, covering API `SIGKILL`, worker `SIGKILL` during uncached build, Redis loss, PostgreSQL readiness fencing/reconnection, Traefik restart, unique activations, and empty final container inventory.

### Phase 15 — User experience and accessibility

**Status:** Available

Full operator workspace (`/projects`) and guided `/demo` walkthrough supporting exact-SHA deployments, build logs, live structured runtime logs, health history, Escape-dismissible confirmations, and role-based control scoping, guarded by Playwright E2E + `axe-core` WCAG 2.1 AA tests (`pnpm test:e2e`, CI job `browser-e2e`).

Exit evidence: `4` Playwright E2E + WCAG 2.1 AA desktop/mobile specs passed in [CI run 48784012674](https://github.com/Zamuel66666/LaunchRail/actions/runs/48784012674), alongside refreshed headless browser screenshots (`project-workspace.png`, `deployment-runtime-log.png`).

### Phase 16 — Benchmarks and public release

**Status:** Available

Controlled `313ab33` benchmarks (`benchmark:api`, `benchmark:deployment`, `benchmark:operations`), zero production advisories (`pnpm audit --prod`), clean-clone setup verification, and updated documentation/evidence records are retained under [acceptance evidence](docs/acceptance-evidence.md) and [benchmarks](docs/benchmarks.md). Independent release-owner sign-off and version tagging remain tracked in the [release checklist](docs/release-checklist.md).

## Change discipline

Each session selects one incomplete milestone, preserves unrelated changes, adds behavior tests and documentation together, runs applicable gates, and publishes one to four coherent Conventional Commits. The roadmap is updated only when evidence changes a phase's status.
