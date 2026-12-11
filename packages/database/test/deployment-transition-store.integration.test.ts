import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { InvalidDeploymentTransitionError } from "@launchrail/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createDatabaseClient,
  DeploymentNotFoundError,
  DeploymentPersistenceConflictError,
  PostgresDeploymentTransitionStore,
  schema,
} from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl === undefined ? describe.skip : describe;

describeWithDatabase("PostgresDeploymentTransitionStore", () => {
  if (databaseUrl === undefined) {
    return;
  }

  const client = createDatabaseClient(databaseUrl);
  const store = new PostgresDeploymentTransitionStore(client.db);

  beforeAll(async () => {
    await migrate(client.db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
  });

  beforeEach(async () => {
    await client.db.execute(sql`truncate table users, organizations cascade`);
  });

  afterAll(async () => {
    await client.close();
  });

  async function seedDeployment(
    options: {
      healthChecked?: boolean;
      organizationId?: string;
      projectId?: string;
      state?: (typeof schema.deploymentState.enumValues)[number];
    } = {},
  ) {
    const organizationId = options.organizationId ?? randomUUID();
    const projectId = options.projectId ?? randomUUID();
    const deploymentId = randomUUID();

    if (options.organizationId === undefined) {
      await client.db.insert(schema.organizations).values({
        id: organizationId,
        name: `Organization ${organizationId.slice(0, 6)}`,
        slug: `org-${organizationId.slice(0, 12)}`,
      });
    }

    if (options.projectId === undefined) {
      await client.db.insert(schema.projects).values({
        healthCheckPort: 3000,
        id: projectId,
        name: `Project ${projectId.slice(0, 6)}`,
        organizationId,
        repositoryName: `repository-${projectId.slice(0, 8)}`,
        repositoryOwner: "launchrail-test",
        runtimeConfig: {
          cpuMillicores: 500,
          memoryMegabytes: 512,
          processLimit: 256,
          readOnlyRootFilesystem: true,
        },
      });
    }

    await client.db.insert(schema.deployments).values({
      configurationSnapshot: { environment: [] },
      healthCheckedAt:
        options.healthChecked === true ||
        options.state === "active" ||
        options.state === "superseded"
          ? new Date()
          : null,
      id: deploymentId,
      organizationId,
      projectId,
      sourceRevision: randomUUID().replaceAll("-", "").padEnd(40, "0"),
      sourceSnapshot: { branch: "main" },
      state: options.state ?? "queued",
    });

    return { deploymentId, organizationId, projectId };
  }

  it("persists a valid transition and event in one transaction", async () => {
    const seeded = await seedDeployment();

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey: "worker-claim-1",
        organizationId: seeded.organizationId,
        to: "cloning",
      }),
    ).resolves.toMatchObject({
      eventSequence: 1,
      from: "queued",
      idempotentReplay: false,
      to: "cloning",
      version: 2,
    });

    const [deployment] = await client.db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.id, seeded.deploymentId));
    const events = await client.db
      .select()
      .from(schema.deploymentEvents)
      .where(eq(schema.deploymentEvents.deploymentId, seeded.deploymentId));
    const audits = await client.db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.targetId, seeded.deploymentId));

    expect(deployment).toMatchObject({
      eventSequence: 1,
      state: "cloning",
      version: 2,
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      fromState: "queued",
      sequence: 1,
      toState: "cloning",
    });
    expect(audits).toHaveLength(1);
  });

  it("returns only the project's recorded preview and safe failure details in scoped history", async () => {
    const active = await seedDeployment({ state: "active" });
    const failed = await seedDeployment({
      organizationId: active.organizationId,
      projectId: active.projectId,
      state: "deploying",
    });
    await client.db.insert(schema.previewRoutes).values({
      deploymentId: active.deploymentId,
      organizationId: active.organizationId,
      hostname: `d-${active.deploymentId}.localhost`,
      hostPort: 42123,
    });
    await store.transition({
      deploymentId: failed.deploymentId,
      organizationId: failed.organizationId,
      idempotencyKey: "history-health-failure",
      to: "deployment_failed",
      failure: {
        category: "health_unhealthy",
        message: "The runtime returned an unhealthy HTTP status",
      },
    });
    const history = await store.listDeployments({
      organizationId: active.organizationId,
      projectId: active.projectId,
      limit: 10,
    });
    expect(history.find((row) => row.deploymentId === active.deploymentId)?.previewHostname).toBe(
      `d-${active.deploymentId}.localhost`,
    );
    expect(history.find((row) => row.deploymentId === failed.deploymentId)).toMatchObject({
      previewHostname: null,
      failureCategory: "health_unhealthy",
      failureMessage: "The runtime returned an unhealthy HTTP status",
    });
    expect(
      await store.listDeployments({
        organizationId: randomUUID(),
        projectId: active.projectId,
        limit: 10,
      }),
    ).toEqual([]);
  });

  it("removes the active release pointer when stopping the active deployment", async () => {
    const seeded = await seedDeployment({ state: "active" });
    await client.db.insert(schema.activeReleases).values({
      activatedAt: new Date(),
      deploymentId: seeded.deploymentId,
      organizationId: seeded.organizationId,
      projectId: seeded.projectId,
      updatedAt: new Date(),
    });

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey: "stop-active-1",
        organizationId: seeded.organizationId,
        to: "stopped",
      }),
    ).resolves.toMatchObject({ from: "active", to: "stopped" });

    await expect(
      client.db
        .select()
        .from(schema.activeReleases)
        .where(eq(schema.activeReleases.projectId, seeded.projectId)),
    ).resolves.toEqual([]);
  });

  it("removes the active release pointer when the active runtime is lost", async () => {
    const seeded = await seedDeployment({ state: "active" });
    await client.db.insert(schema.runtimeInstances).values({
      containerId: "c".repeat(64),
      deploymentId: seeded.deploymentId,
      imageDigest: `sha256:${"a".repeat(64)}`,
      organizationId: seeded.organizationId,
      hostPort: 40_000,
      state: "running",
    });
    await client.db.insert(schema.activeReleases).values({
      activatedAt: new Date(),
      deploymentId: seeded.deploymentId,
      organizationId: seeded.organizationId,
      projectId: seeded.projectId,
      updatedAt: new Date(),
    });

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        failure: {
          category: "runtime_start_failed",
          message: "The active runtime is no longer present on the Docker host",
        },
        idempotencyKey: `worker-runtime-lost-${seeded.deploymentId}`,
        organizationId: seeded.organizationId,
        to: "deployment_failed",
      }),
    ).resolves.toMatchObject({ from: "active", to: "deployment_failed" });

    await expect(
      client.db
        .select()
        .from(schema.activeReleases)
        .where(eq(schema.activeReleases.projectId, seeded.projectId)),
    ).resolves.toEqual([]);
    await expect(
      client.db
        .select()
        .from(schema.runtimeInstances)
        .where(eq(schema.runtimeInstances.deploymentId, seeded.deploymentId)),
    ).resolves.toMatchObject([{ cleanupState: "complete", state: "failed" }]);
  });

  it("returns the stored result when an idempotency key is replayed", async () => {
    const seeded = await seedDeployment();
    const command = {
      deploymentId: seeded.deploymentId,
      idempotencyKey: "worker-claim-replay",
      organizationId: seeded.organizationId,
      to: "cloning" as const,
    };

    const first = await store.transition(command);
    const replay = await store.transition(command);

    expect(first.idempotentReplay).toBe(false);
    expect(replay).toEqual({ ...first, idempotentReplay: true });
    await expect(
      client.db
        .select()
        .from(schema.deploymentEvents)
        .where(eq(schema.deploymentEvents.deploymentId, seeded.deploymentId)),
    ).resolves.toHaveLength(1);
  });

  it("rejects an idempotency key reused for a different transition target", async () => {
    const seeded = await seedDeployment();
    const idempotencyKey = "mismatched-transition-replay";

    await store.transition({
      deploymentId: seeded.deploymentId,
      idempotencyKey,
      organizationId: seeded.organizationId,
      to: "cancelling",
    });
    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey,
        organizationId: seeded.organizationId,
        to: "cloning",
      }),
    ).rejects.toBeInstanceOf(DeploymentPersistenceConflictError);

    const [deployment] = await client.db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.id, seeded.deploymentId));
    expect(deployment).toMatchObject({ eventSequence: 1, state: "cancelling", version: 2 });
    await expect(
      client.db
        .select()
        .from(schema.deploymentEvents)
        .where(eq(schema.deploymentEvents.deploymentId, seeded.deploymentId)),
    ).resolves.toHaveLength(1);
  });

  it("rejects failure-transition replay with different safe details", async () => {
    const seeded = await seedDeployment({ state: "building" });
    const idempotencyKey = "mismatched-failure-replay";

    await store.transition({
      deploymentId: seeded.deploymentId,
      failure: { category: "build_failed", message: "The build command failed safely" },
      idempotencyKey,
      organizationId: seeded.organizationId,
      to: "build_failed",
    });
    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        failure: { category: "build_timeout", message: "The build exceeded its time limit" },
        idempotencyKey,
        organizationId: seeded.organizationId,
        to: "build_failed",
      }),
    ).rejects.toBeInstanceOf(DeploymentPersistenceConflictError);

    const [event] = await client.db
      .select()
      .from(schema.deploymentEvents)
      .where(eq(schema.deploymentEvents.deploymentId, seeded.deploymentId));
    expect(event?.metadata).toEqual({
      failureCategory: "build_failed",
      failureMessage: "The build command failed safely",
    });
  });

  it("removes a preview route when a deployment fails", async () => {
    const seeded = await seedDeployment({ state: "building" });
    await client.db.insert(schema.previewRoutes).values({
      deploymentId: seeded.deploymentId,
      organizationId: seeded.organizationId,
      hostname: `d-${seeded.deploymentId}.localhost`,
      hostPort: 43_123,
    });
    await store.transition({
      deploymentId: seeded.deploymentId,
      failure: { category: "build_failed", message: "The build command failed safely" },
      idempotencyKey: "route-cleanup-failure",
      organizationId: seeded.organizationId,
      to: "build_failed",
    });
    await expect(
      client.db
        .select()
        .from(schema.previewRoutes)
        .where(eq(schema.previewRoutes.deploymentId, seeded.deploymentId)),
    ).resolves.toHaveLength(0);
  });

  it("rejects promotion replay backed by a non-promotion result", async () => {
    const candidate = await seedDeployment({ healthChecked: true, state: "health_checking" });
    const idempotencyKey = "mismatched-promotion-replay";
    await client.db.insert(schema.deploymentCommands).values({
      deploymentId: candidate.deploymentId,
      idempotencyKey,
      organizationId: candidate.organizationId,
      result: {
        deploymentId: candidate.deploymentId,
        eventSequence: 1,
        from: "queued",
        to: "cloning",
        version: 2,
      },
    });

    await expect(
      store.promote({
        deploymentId: candidate.deploymentId,
        idempotencyKey,
        organizationId: candidate.organizationId,
      }),
    ).rejects.toBeInstanceOf(DeploymentPersistenceConflictError);
    await expect(client.db.select().from(schema.activeReleases)).resolves.toHaveLength(0);
  });

  it("preserves a healthy candidate preview route through promotion", async () => {
    const candidate = await seedDeployment({ healthChecked: true, state: "health_checking" });
    await client.db.insert(schema.previewRoutes).values({
      deploymentId: candidate.deploymentId,
      organizationId: candidate.organizationId,
      hostname: `d-${candidate.deploymentId}.localhost`,
      hostPort: 43_124,
    });
    await expect(
      store.promote({
        deploymentId: candidate.deploymentId,
        idempotencyKey: "promote-route-preservation",
        organizationId: candidate.organizationId,
      }),
    ).resolves.toMatchObject({ to: "active" });
    await expect(
      client.db
        .select()
        .from(schema.previewRoutes)
        .where(eq(schema.previewRoutes.deploymentId, candidate.deploymentId)),
    ).resolves.toHaveLength(1);
  });

  it("rolls back the state update when event persistence fails", async () => {
    const seeded = await seedDeployment();
    await client.db.insert(schema.deploymentEvents).values({
      deploymentId: seeded.deploymentId,
      fromState: null,
      kind: "test_conflict",
      organizationId: seeded.organizationId,
      sequence: 1,
      toState: "queued",
    });

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey: "forced-event-conflict",
        organizationId: seeded.organizationId,
        to: "cloning",
      }),
    ).rejects.toThrow();

    const [deployment] = await client.db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.id, seeded.deploymentId));
    expect(deployment).toMatchObject({
      eventSequence: 0,
      state: "queued",
      version: 1,
    });
  });

  it("rejects invalid transitions without writing state or events", async () => {
    const seeded = await seedDeployment();

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey: "skip-build",
        organizationId: seeded.organizationId,
        to: "deploying",
      }),
    ).rejects.toThrow("Deployment cannot transition from queued to deploying");

    const [deployment] = await client.db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.id, seeded.deploymentId));
    expect(deployment?.state).toBe("queued");
    await expect(
      client.db
        .select()
        .from(schema.deploymentEvents)
        .where(eq(schema.deploymentEvents.deploymentId, seeded.deploymentId)),
    ).resolves.toHaveLength(0);
  });

  it("does not reveal a deployment through another organization", async () => {
    const seeded = await seedDeployment();

    await expect(
      store.transition({
        deploymentId: seeded.deploymentId,
        idempotencyKey: "cross-tenant",
        organizationId: randomUUID(),
        to: "cloning",
      }),
    ).rejects.toBeInstanceOf(DeploymentNotFoundError);
  });

  it("enforces project ownership in the database", async () => {
    const first = await seedDeployment();
    const second = await seedDeployment();

    await expect(
      client.db.insert(schema.deployments).values({
        configurationSnapshot: {},
        organizationId: first.organizationId,
        projectId: second.projectId,
        sourceRevision: "a".repeat(40),
        sourceSnapshot: {},
      }),
    ).rejects.toThrow();

    await expect(client.db.select().from(schema.deployments)).resolves.toHaveLength(2);
  });

  it("keeps deployment source and configuration snapshots immutable", async () => {
    const seeded = await seedDeployment();

    await expect(
      client.db
        .update(schema.deployments)
        .set({ configurationSnapshot: { changed: true } })
        .where(eq(schema.deployments.id, seeded.deploymentId)),
    ).rejects.toThrow();

    const [deployment] = await client.db
      .select({ configurationSnapshot: schema.deployments.configurationSnapshot })
      .from(schema.deployments)
      .where(eq(schema.deployments.id, seeded.deploymentId));
    expect(deployment?.configurationSnapshot).toEqual({ environment: [] });
  });

  it("requires recorded health success before promotion", async () => {
    const candidate = await seedDeployment({ state: "health_checking" });

    await expect(
      store.promote({
        deploymentId: candidate.deploymentId,
        idempotencyKey: "premature-promotion",
        organizationId: candidate.organizationId,
      }),
    ).rejects.toBeInstanceOf(DeploymentPersistenceConflictError);

    await expect(client.db.select().from(schema.activeReleases)).resolves.toHaveLength(0);
  });

  it("preserves the active release when a candidate fails", async () => {
    const active = await seedDeployment({ state: "active" });
    const candidate = await seedDeployment({
      organizationId: active.organizationId,
      projectId: active.projectId,
      state: "health_checking",
    });
    await client.db.insert(schema.activeReleases).values({
      deploymentId: active.deploymentId,
      organizationId: active.organizationId,
      projectId: active.projectId,
    });

    await store.transition({
      deploymentId: candidate.deploymentId,
      failure: { category: "health_unhealthy", message: "Health check did not pass" },
      idempotencyKey: "candidate-health-failed",
      organizationId: candidate.organizationId,
      to: "deployment_failed",
    });

    const [release] = await client.db.select().from(schema.activeReleases);
    expect(release?.deploymentId).toBe(active.deploymentId);
  });

  it("does not supersede an active deployment outside promotion", async () => {
    const active = await seedDeployment({ state: "active" });
    await client.db.insert(schema.activeReleases).values({
      deploymentId: active.deploymentId,
      organizationId: active.organizationId,
      projectId: active.projectId,
    });

    await expect(
      store.transition({
        deploymentId: active.deploymentId,
        idempotencyKey: "unsafe-direct-supersede",
        organizationId: active.organizationId,
        to: "superseded",
      }),
    ).rejects.toBeInstanceOf(DeploymentPersistenceConflictError);

    const [deployment] = await client.db
      .select()
      .from(schema.deployments)
      .where(eq(schema.deployments.id, active.deploymentId));
    const [release] = await client.db.select().from(schema.activeReleases);
    expect(deployment?.state).toBe("active");
    expect(release?.deploymentId).toBe(active.deploymentId);
  });

  it("serializes concurrent promotions to one active release", async () => {
    const first = await seedDeployment({
      healthChecked: true,
      state: "health_checking",
    });
    const second = await seedDeployment({
      healthChecked: true,
      organizationId: first.organizationId,
      projectId: first.projectId,
      state: "health_checking",
    });

    await Promise.all([
      store.promote({
        deploymentId: first.deploymentId,
        idempotencyKey: "promote-first",
        organizationId: first.organizationId,
      }),
      store.promote({
        deploymentId: second.deploymentId,
        idempotencyKey: "promote-second",
        organizationId: second.organizationId,
      }),
    ]);

    const projectDeployments = await client.db
      .select({ id: schema.deployments.id, state: schema.deployments.state })
      .from(schema.deployments)
      .where(eq(schema.deployments.projectId, first.projectId));
    const releases = await client.db
      .select()
      .from(schema.activeReleases)
      .where(eq(schema.activeReleases.projectId, first.projectId));

    expect(projectDeployments.filter(({ state }) => state === "active")).toHaveLength(1);
    expect(projectDeployments.filter(({ state }) => state === "superseded")).toHaveLength(1);
    expect(releases).toHaveLength(1);
    expect(projectDeployments.find(({ state }) => state === "active")?.id).toBe(
      releases[0]?.deploymentId,
    );
  });

  it("serializes concurrent promotion and stop without deadlocks or stale active pointers", async () => {
    const active = await seedDeployment({ state: "active" });
    const candidate = await seedDeployment({
      healthChecked: true,
      organizationId: active.organizationId,
      projectId: active.projectId,
      state: "health_checking",
    });
    await client.db.insert(schema.activeReleases).values({
      deploymentId: active.deploymentId,
      organizationId: active.organizationId,
      projectId: active.projectId,
    });

    const results = await Promise.allSettled([
      store.promote({
        deploymentId: candidate.deploymentId,
        idempotencyKey: "race-promote-candidate",
        organizationId: candidate.organizationId,
      }),
      store.transition({
        deploymentId: active.deploymentId,
        idempotencyKey: "race-stop-active",
        organizationId: active.organizationId,
        to: "stopped",
      }),
    ]);

    const [promoteResult, stopResult] = results;
    expect(promoteResult?.status).toBe("fulfilled");
    if (stopResult?.status === "rejected") {
      expect(
        stopResult.reason instanceof InvalidDeploymentTransitionError ||
          stopResult.reason instanceof DeploymentPersistenceConflictError,
      ).toBe(true);
    }
    const [activeRow] = await client.db
      .select({ state: schema.deployments.state })
      .from(schema.deployments)
      .where(eq(schema.deployments.id, active.deploymentId));
    const [candidateRow] = await client.db
      .select({ state: schema.deployments.state })
      .from(schema.deployments)
      .where(eq(schema.deployments.id, candidate.deploymentId));
    const releases = await client.db
      .select()
      .from(schema.activeReleases)
      .where(eq(schema.activeReleases.projectId, active.projectId));

    expect(candidateRow?.state).toBe("active");
    expect(releases).toHaveLength(1);
    expect(releases[0]?.deploymentId).toBe(candidate.deploymentId);
    expect(activeRow?.state).toBe(stopResult?.status === "fulfilled" ? "stopped" : "superseded");
  });

  it("serializes concurrent stop and rollback on the active release cleanly", async () => {
    const active = await seedDeployment({ state: "active" });
    await seedDeployment({
      healthChecked: true,
      organizationId: active.organizationId,
      projectId: active.projectId,
      state: "superseded",
    });
    await client.db.insert(schema.activeReleases).values({
      deploymentId: active.deploymentId,
      organizationId: active.organizationId,
      projectId: active.projectId,
    });

    const results = await Promise.allSettled([
      store.transition({
        deploymentId: active.deploymentId,
        idempotencyKey: "race-stop-vs-rollback",
        organizationId: active.organizationId,
        to: "stopped",
      }),
      store.rollback({
        deploymentId: active.deploymentId,
        idempotencyKey: "race-rollback-vs-stop",
        organizationId: active.organizationId,
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected[0]?.reason instanceof InvalidDeploymentTransitionError ||
        rejected[0]?.reason instanceof DeploymentPersistenceConflictError,
    ).toBe(true);

    const [activeRow] = await client.db
      .select({ state: schema.deployments.state })
      .from(schema.deployments)
      .where(eq(schema.deployments.id, active.deploymentId));
    const releases = await client.db
      .select()
      .from(schema.activeReleases)
      .where(eq(schema.activeReleases.projectId, active.projectId));
    if (activeRow?.state === "stopped") {
      expect(releases).toHaveLength(0);
    } else {
      expect(activeRow?.state).toBe("rolling_back");
      expect(releases).toHaveLength(1);
    }
  });

  it("serializes concurrent cancellation and promotion on the same candidate cleanly", async () => {
    const candidate = await seedDeployment({ healthChecked: true, state: "health_checking" });

    const results = await Promise.allSettled([
      store.transition({
        deploymentId: candidate.deploymentId,
        idempotencyKey: "race-cancel-candidate",
        organizationId: candidate.organizationId,
        to: "cancelling",
      }),
      store.promote({
        deploymentId: candidate.deploymentId,
        idempotencyKey: "race-promote-same-candidate",
        organizationId: candidate.organizationId,
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected[0]?.reason instanceof InvalidDeploymentTransitionError ||
        rejected[0]?.reason instanceof DeploymentPersistenceConflictError,
    ).toBe(true);

    const [candidateRow] = await client.db
      .select({ state: schema.deployments.state })
      .from(schema.deployments)
      .where(eq(schema.deployments.id, candidate.deploymentId));
    const releases = await client.db
      .select()
      .from(schema.activeReleases)
      .where(eq(schema.activeReleases.projectId, candidate.projectId));
    if (candidateRow?.state === "active") {
      expect(releases).toHaveLength(1);
    } else {
      expect(candidateRow?.state).toBe("cancelling");
      expect(releases).toHaveLength(0);
    }
  });
});
