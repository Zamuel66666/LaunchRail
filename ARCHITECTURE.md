# LaunchRail architecture

## Plain-language overview

LaunchRail separates the quick work of accepting a deployment request from the slow and failure-prone work of preparing source, building an OCI image with constrained BuildKit, starting a hardened container runtime, probing health checks, and updating Traefik preview routing. PostgreSQL durably owns deployments, transitions, encrypted secrets, webhook deliveries, build logs, audit events, and release locks; BullMQ wakes a dedicated worker process without carrying secrets or project settings.

The first version is a modular monolith with a separate worker process. This keeps local operation and transactions understandable while preserving boundaries that can be extracted later if measured needs justify it.

## System context

```mermaid
flowchart TB
    User["Developer using a browser"]
    GH["GitHub repositories and webhooks"]
    LR["LaunchRail"]
    Host["Local Docker host"]
    App["Deployed application"]
    Obs["Local observability stack"]

    User -->|"configure, deploy, inspect, control"| LR
    GH -->|"source and verified push events"| LR
    LR -->|"build and run restricted containers"| Host
    Host --> App
    User -->|"open preview URL"| App
    LR -->|"logs, metrics, traces"| Obs
```

## Runtime containers

```mermaid
flowchart LR
    Browser["Browser"] --> Web["Next.js web"]
    Web --> API["Fastify API"]
    GitHub["GitHub"] --> API

    API --> Postgres[("PostgreSQL")]
    API --> Redis[("Redis")]
    API --> Stream["SSE log and event stream"]
    Redis --> Worker["BullMQ worker"]
    GitHub --> Worker
    Worker --> Postgres
    Worker --> BuildKit["Docker BuildKit"]
    Worker --> Docker["Docker Engine"]
    Worker --> Traefik["Traefik configuration"]
    Docker --> Workload["Restricted app container"]
    Traefik --> Workload

    API --> Prometheus["Prometheus metrics & OTLP traces"]
    Worker --> Prometheus
```

The web application runs alongside the Fastify API (`apps/web` and `apps/api`). The API remains the sole authentication, authorization, and orchestration boundary; browser code never talks directly to Docker, Redis, BuildKit, Traefik, or PostgreSQL.

## Component responsibilities

### Web application

- Presents sign-in, role-aware organization project CRUD, write-only encrypted environment variable controls, deployment timeline with manual commit deploy/retry/cancel/rollback/stop controls, health checks, retained build logs, live runtime logs, operator audit events, and GitHub webhook delivery retry.
- Uses strict typed API helpers (`apps/web/lib/api.ts`) and treats server state as authoritative.
- Polls deployment timelines on an interval while releases are active or transitioning.
- Confirms destructive or release-altering operations (`archive`, `remove variable`, `cancel`, `rollback`, `stop`) and provides accessible loading, empty, success, and failure states verified by automated WCAG 2.1 AA Playwright tests.

### API

- Authenticates users and authorizes every organization-scoped operation.
- Validates repository, project, deployment, health-check, and secret inputs.
- Exposes project create/read/update/archive and write-only environment-variable operations without returning encrypted or plaintext values.
- Persists deployment intent before publishing a job.
- Exposes resource APIs, control endpoints, health endpoints, and event streams.
- Verifies and deduplicates GitHub webhook deliveries.
- Never performs a container build within a request handler.

The Fastify API exposes identity/session/CSRF-checked organization endpoints, project and write-only secret routes, manual deployment creation and retry endpoints, transition controls (`promote`, `cancel`, `rollback`, `stop`), health/build-log/runtime-log/event/audit reads, signed `POST /v1/webhooks/github` delivery verification with replay deduplication and operator retry, `/health`, `/ready`, and `/metrics`.

### Deployment worker

- Claims typed deployment jobs from BullMQ.
- Runs idempotent orchestration steps with bounded retries and timeouts.
- Uses infrastructure ports for public GitHub resolution/checkout, constrained BuildKit builds, hardened Docker container runtimes, direct health checks, and Traefik dynamic route management.
- Persists transitions and failure categories transactionally.
- Emits heartbeat and recovery information and shuts down gracefully.

The worker advances durable PostgreSQL stages cleanly across restarts: `deployment.claim` (`queued` -> `cloning`), `deployment.prepare_source` (`cloning` -> `building`), `deployment.build` (`building` -> `deploying`), and `deployment.start_runtime` (`deploying` -> `health_checking` -> `active` / `deployment_failed`), plus separate leased rollback execution (`rolling_back` -> target `active` / `rolled_back` or `rollback_failed`) and periodic reconciliation that recovers expired leases, dispatches missed follow-ups, converges Traefik routes, and cleans orphaned containers/images/staging directories.

### PostgreSQL

- Stores identity, configuration metadata, deployment state, event history, encrypted secrets, webhook deliveries, audit events, durable deployment work items, leases, dead-letter metadata, worker heartbeats, and immutable source-preparation metadata.
- Provides transaction boundaries for project writes/archival, secret replacement, deployment transitions, and active-release promotion.
- Is the source of truth; Redis queue state is not the authoritative deployment state.

### Redis and BullMQ

- Delivers identifier-only deployment wake-up jobs; PostgreSQL owns retries, backoff timestamps, cancellation/rollback intents, and reconciliation recovery if Redis is temporarily unavailable.
- Uses stable job and idempotency keys derived from a persisted work-item ID.
- Provides at-least-once delivery; consumers validate the contract, reload PostgreSQL, and tolerate duplicates.
- Does not own attempts, leases, completion, or dead-letter truth; deleting Redis data cannot erase those PostgreSQL records.

### Docker BuildKit and Docker Engine

- Build immutable images from constrained repository checkouts.
- Run workloads with explicit CPU, memory, timeout, filesystem, network, and privilege policies.
- Expose operations through adapters rather than domain services calling a Docker client directly.

### Traefik

- Maps generated preview hostnames to known runtime instances.
- Applies route changes only after orchestration authorizes them.
- Supports route restoration from PostgreSQL state after restart.

### Observability services

- Receive structured logs, traces, and metrics through OpenTelemetry conventions.
- Correlate HTTP requests, jobs, deployments, and runtime resources without recording secret values.
- Expose Prometheus-compatible metrics and documented Grafana queries or dashboards.

## Module boundaries

The API and worker share domain and application packages, not framework globals.

| Module        | Owns                                               | Must not own                    |
| ------------- | -------------------------------------------------- | ------------------------------- |
| Identity      | users, sessions, organizations, memberships        | deployment orchestration        |
| Projects      | repository and deployment configuration            | Git clone implementation        |
| Deployments   | state machine, events, promotion, rollback rules   | Docker client calls             |
| Sources       | repository references and commit metadata          | HTTP authorization              |
| Jobs          | typed contracts, idempotency, retry policy         | deployment business rules       |
| Secrets       | encryption and redacted access                     | arbitrary environment rendering |
| Webhooks      | signature validation, deduplication, event mapping | direct build execution          |
| Audit         | actor/action/resource records                      | application logs                |
| Observability | correlation and telemetry contracts                | domain state authority          |

Dependencies point inward: infrastructure adapters depend on application ports, and application services depend on the domain model. Database, queue, source, build, runtime, and routing adapters enforce ownership, lifecycle transitions, canonical PostgreSQL row locks, leases, and integrity checks directly rather than relying on Redis or client-side filtering.

## Infrastructure ports

Implemented application ports remain small and capability-oriented:

```ts
interface RepositoryProvider {
  resolveRevision(command: ResolveRepositoryRevisionCommand): Promise<ResolvedRepositoryRevision>;
}

interface RepositoryCheckout {
  prepare(command: CheckoutRepositoryCommand): Promise<PreparedRepositoryCheckout>;
  remove(checkoutKey: string): Promise<void>;
}

interface ImageBuilder {
  build(request: BuildRequest, sink: LogSink, signal: AbortSignal): Promise<BuiltImage>;
}

interface ContainerRuntime {
  start(request: StartRequest): Promise<RuntimeInstance>;
  stop(instanceId: string): Promise<void>;
  streamLogs(instanceId: string, sink: LogSink, signal: AbortSignal): Promise<void>;
}

interface RouteManager {
  activate(route: PreviewRoute, target: RuntimeTarget): Promise<void>;
  remove(route: PreviewRoute): Promise<void>;
  reconcile(expected: ReadonlyArray<ActiveRoute>): Promise<ReconcileResult>;
}

interface DeploymentQueuePublisher {
  enqueue(job: DeploymentJob): Promise<{ readonly jobId: string }>;
}

interface HealthChecker {
  waitUntilHealthy(
    target: RuntimeTarget,
    policy: HealthPolicy,
    signal: AbortSignal,
  ): Promise<HealthResult>;
}

interface SecretCipher {
  encrypt(plaintext: Uint8Array, context: SecretContext): Promise<EncryptedSecret>;
  decrypt(ciphertext: EncryptedSecret, context: SecretContext): Promise<Uint8Array>;
}
```

GitHub webhook processing is split into signature verification, delivery storage, event mapping, and deployment triggering so duplicate and unsupported events can be handled without invoking infrastructure.

## Initial data model outline

All organization-owned records carry an `organization_id`; authorization queries must include it rather than filtering only after retrieval.

| Entity               | Purpose and key invariants                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| User                 | Human identity; authentication details are stored separately from profile data.                                      |
| Organization         | Tenant boundary and owner of projects, secrets, deployments, and audit events.                                       |
| Membership           | Unique user/organization pair with an explicit role.                                                                 |
| Session              | Hashed opaque token metadata, expiry, and revocation state.                                                          |
| Project              | Repository reference, selected branch, Dockerfile path, runtime and health configuration.                            |
| Deployment           | Immutable resolved source revision plus current state, attempt, failure category, and timestamps.                    |
| Deployment event     | Append-only transition and diagnostic history with monotonic ordering per deployment.                                |
| Deployment job       | Durable kind/version, due time, attempts, lease fence, safe failure, and terminal result.                            |
| Source preparation   | Immutable portable checkout identity, exact commit/tree, manifest totals, and configured/resolved Dockerfile digest. |
| Worker heartbeat     | Operational worker version/status, heartbeat time, and active-job count.                                             |
| Build log            | Ordered, bounded log chunks with redaction applied before persistence or fan-out.                                    |
| Runtime instance     | Container/image identifiers, lifecycle state, resource metadata, and cleanup status.                                 |
| Active release       | One project-level pointer updated atomically only after health succeeds.                                             |
| Environment variable | Name, scope, encrypted value, key version, and redacted metadata.                                                    |
| Webhook delivery     | Unique provider delivery ID, verification result, processing result, and received time.                              |
| Audit event          | Immutable actor, action, target, organization, outcome, and correlation metadata.                                    |

Database constraints enforce unique memberships, unique active project names, typed project bounds, unique webhook deliveries, one active release per project, valid identifiers, authenticated-encryption envelope shape, and referential ownership. Project configuration and deployment transition services lock affected rows and append audit/event records within their state-changing transaction.

## Key request flows

### Manage project configuration

1. The API authenticates the session and checks an organization role permission.
2. Transport schemas reject unknown/malformed shapes; domain rules normalize the canonical GitHub URL and validate branch, relative Dockerfile, origin-only health path, port, and runtime bounds.
3. The PostgreSQL adapter scopes by organization and writes the project plus audit event in one transaction.
4. Update/archive operations lock the row and compare `expectedVersion`; stale clients receive a conflict.
5. Archive rejects an active release or non-terminal deployment, purges encrypted variables, retains terminal deployment history, increments the version, and hides the project from active reads.

### Store environment variable

1. The API requires owner/admin secret permission and validates the normalized uppercase name and UTF-8 value size.
2. AES-256-GCM encrypts the value with a fresh nonce and an authentication tag. Additional authenticated data binds the purpose/envelope version to organization, project, and variable name.
3. The adapter replaces ciphertext and envelope metadata transactionally and records a value-free audit event.
4. API reads expose only variable IDs, names, and timestamps to owner/admin users. Plaintext, ciphertext, nonce, tag, algorithm, and key version never cross the response boundary.

### Start deployment

1. The API authorizes the actor (`deployment:create` or verified GitHub `push` webhook delivery) and validates project configuration and exact commit revision.
2. In PostgreSQL, it creates an immutable deployment request (with its immutable `sourceSnapshot`), an initial `queued` event, and a `deployment.claim` work item in one transaction.
3. After commit, it enqueues an identifier-only wake-up using the durable work-item ID and propagates `traceparent`/`tracestate` metadata across the BullMQ payload.
4. A periodic worker reconciliation path creates any missing claim/follow-up work items and republishes persisted due work if Redis wake-up failed.
5. The worker leases the work item with a `leaseToken`, reloads immutable deployment input, advances `queued` -> `cloning`, and creates the next `deployment.prepare_source` work item atomically.

### Prepare repository source

1. The source work item reloads only the deployment's immutable provider/owner/repository/requested-reference/Dockerfile snapshot and exact `source_revision`; mutable project configuration is not consulted.
2. The provider makes bounded unauthenticated requests to fixed GitHub API origins, rejects redirects/private repositories/truncated trees/unsupported modes, and proves the persisted exact commit resolves to the expected tree. The original requested reference remains trace metadata and is not re-resolved by the worker.
3. The checkout adapter creates a private staging directory under the configured worker-owned root and invokes the fixed Git executable with argument arrays, isolated environment/configuration, disabled credentials/hooks/smudge/submodules, an HTTPS-only protocol policy, and one absolute cancellation deadline.
4. After exact-SHA fetch and checkout, a non-following filesystem walk verifies the Git manifest/blob identities; bounds files/bytes/path/depth; rejects special files, LFS pointers, and unsafe symlinks; and hashes a contained non-empty Dockerfile.
5. A validated staging checkout is atomically renamed to a deterministic checkout ID with a trusted manifest marker. A retry adopts it only after revalidating the complete marker and live files.
6. One PostgreSQL transaction rechecks the lease and immutable source, inserts or compares the portable source-preparation row, transitions `cloning` to `building`, and completes the job. Permanent or exhausted source failure instead atomically records `build_failed` and dead-letter state.

### Promote healthy release

1. The worker starts a candidate runtime without changing the active route.
2. Health checks run against the candidate directly.
3. A database transaction verifies the candidate state and records the active-release decision.
4. The route adapter switches traffic and reports the applied configuration.
5. Reconciliation repairs a route/database mismatch after a crash; the previous runtime is retained until activation is confirmed.

The lifecycle and crash windows are specified in [docs/deployment-lifecycle.md](docs/deployment-lifecycle.md).

## Delivery and consistency guarantees

- Queue and webhook processing are **at least once**, not exactly once.
- Deployment commands use stable idempotency keys and compare persisted state before side effects.
- PostgreSQL is authoritative for desired state; Docker and Traefik are reconciled external state.
- Logs may be delivered more than once across reconnects and therefore carry sequence identifiers.
- Promotion is transactional at the data layer and convergent at the proxy layer; the exact crash behavior will be tested and documented.

## Repository layout

```text
apps/
  api/          Fastify HTTP and event-stream adapters
  web/          Next.js user interface
  worker/       BullMQ consumers and orchestration
packages/
  application/   use cases and persistence ports
  build/         constrained BuildKit image builder and context snapshot adapter
  config/        validated shared configuration
  contracts/     API, event, and job schemas
  database/      Drizzle schema, migrations, and PostgreSQL adapters
  domain/        framework-independent deployment rules
  observability/ OpenTelemetry OTLP exporter, structured logs, and Prometheus metrics
  queue/         BullMQ wake-up adapter and retry-backoff policy
  routing/       Traefik dynamic file-provider manager
  runtime/       hardened Docker container runtime and loopback health checker
  source/        public GitHub resolver and hardened exact-SHA checkout adapter
docs/            lifecycle, operations, decisions, benchmarks, and acceptance evidence
```

The implemented platform spans identity and organization RBAC, project/secret management, immutable deployments, constrained BuildKit image building, hardened Docker runtime execution and preview routing, idempotent controls and rollback, signed GitHub webhooks with replay deduplication and retry, OpenTelemetry/Prometheus/Grafana observability, Playwright WCAG 2.1 AA E2E coverage, and crash/outage reconciliation.

## Architecture decisions

Accepted decisions are recorded in [docs/adr](docs/adr):

- [ADR-0001: Modular monolith with a separate worker](docs/adr/0001-modular-monolith-and-worker.md)
- [ADR-0002: Fastify, Next.js, and shared TypeScript contracts](docs/adr/0002-application-stack.md)
- [ADR-0003: PostgreSQL, Drizzle, Redis, and BullMQ](docs/adr/0003-persistence-and-jobs.md)
- [ADR-0004: Docker BuildKit, Traefik, and server-sent events](docs/adr/0004-deployment-infrastructure.md)
- [ADR-0005: License LaunchRail under Apache 2.0](docs/adr/0005-apache-2-license.md)

## Known limitations

- **Single-host local scope**: LaunchRail runs on one trusted host with local Docker Engine, BuildKit, PostgreSQL, Redis, and Traefik; it is not production-ready, high-availability, or safe for hostile multi-tenant workloads.
- **Public GitHub unauthenticated resolution**: `GitHubRepositoryProvider` uses unauthenticated GitHub REST API requests (subject to GitHub's 60 requests/hour IP rate limit) and does not support private repositories, Git LFS, or submodules.
- **Polling UI & bounded log retention**: The web UI polls API endpoints instead of consuming Server-Sent Events (`SSE`), and runtime logs read the latest bounded tail on demand from an existing container.
- **Operational exclusions**: Automated key rotation/re-encryption, password recovery, second-factor authentication, wildcard custom TLS termination, and horizontal multi-worker container scheduling are intentionally out of scope for v1.
- **Local monitoring**: Source checkout byte/file limits are checked during non-following scans and process-health endpoints measure process responsiveness rather than external dependency saturation.
