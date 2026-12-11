import { randomUUID } from "node:crypto";
import { buildServer } from "../../apps/api/dist/server.js";
import {
  ProjectConflictError,
  ProjectNotFoundError,
} from "../../packages/application/dist/index.js";
import { permissionsForRole } from "../../packages/domain/dist/index.js";

const organizationId = "11111111-1111-4111-8111-111111111111";
const webOrigin = "http://localhost:3199";
const e2ePassword = "e2e-launchrail-password-2026";
const activeRevision = "a".repeat(40);
const failedRevision = "b".repeat(40);

const users = [
  {
    id: "22222222-2222-4222-8222-222222222221",
    email: "owner@e2e.launchrail.test",
    displayName: "E2E Owner",
    role: "owner",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    email: "viewer@e2e.launchrail.test",
    displayName: "E2E Viewer",
    role: "viewer",
  },
];

const sessions = new Map();
const projects = new Map();
const deployments = new Map();
const deploymentEvents = new Map();
const healthChecks = new Map();
const buildLogs = new Map();
const runtimeLogs = new Map();
const auditEvents = [];
const webhookDeliveries = [
  {
    attemptCount: 1,
    deliveryId: "33333333-3333-4333-8333-333333333331",
    duplicate: false,
    eventName: "push",
    organizationId,
    payloadDigest: "c".repeat(64),
    processingError: "trigger_failed",
    processingState: "failed",
    provider: "github",
    receivedAt: new Date("2026-10-12T10:00:00.000Z"),
    verificationState: "verified",
    push: {
      branch: "main",
      repositoryName: "launchrail",
      repositoryOwner: "zamuel66666",
      sourceRevision: activeRevision,
    },
  },
];

function toSessionUser(user) {
  return {
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    memberships: [
      {
        organizationId,
        organizationName: "LaunchRail E2E",
        organizationSlug: "launchrail-e2e",
        role: user.role,
        permissions: permissionsForRole(user.role),
      },
    ],
  };
}

function recordAudit(action, actorUserId, targetId, targetType, outcome = "succeeded") {
  auditEvents.unshift({
    id: randomUUID(),
    action,
    actorUserId,
    createdAt: new Date(),
    metadata: {},
    organizationId,
    outcome,
    targetId,
    targetType,
  });
}

function seedDeployment(projectId, sourceRevision, state, options = {}) {
  const deploymentId = randomUUID();
  const createdAt = options.createdAt ?? new Date();
  const isActive = state === "active";
  deployments.set(deploymentId, {
    deploymentId,
    projectId,
    organizationId,
    sourceRevision,
    state,
    createdAt,
    finishedAt:
      state === "build_failed" || state === "deployment_failed" || state === "stopped"
        ? new Date(createdAt.getTime() + 1000)
        : null,
    healthCheckedAt:
      isActive || state === "superseded" ? new Date(createdAt.getTime() + 800) : null,
    previewHostname: isActive ? `d-${deploymentId}.localhost` : null,
    failureCategory: options.failureCategory ?? null,
    failureMessage: options.failureMessage ?? null,
    version: 1,
  });
  deploymentEvents.set(deploymentId, [
    {
      createdAt,
      fromState: null,
      kind: "deployment_created",
      metadata: {},
      sequence: 1,
      toState: "queued",
    },
    ...(options.extraEvents ?? []),
  ]);
  healthChecks.set(
    deploymentId,
    options.healthChecks ?? [
      {
        checkedAt: new Date(createdAt.getTime() + 700),
        durationMs: 14,
        outcome: isActive ? "passed" : "failed",
        statusCode: isActive ? 200 : 503,
      },
    ],
  );
  buildLogs.set(deploymentId, [
    {
      attempt: 1,
      content: "Step 1/2 : FROM node:22.23.3-alpine\nStep 2/2 : COPY server.mjs .\n",
      createdAt,
      sequence: 1,
      stream: "stdout",
    },
  ]);
  runtimeLogs.set(
    deploymentId,
    isActive ? "2026-10-12T10:01:00.000Z Node example ready on port 3000\n" : "",
  );
  recordAudit("deployment.create", users[0].id, deploymentId, "deployment");
  return deploymentId;
}

const identityStore = {
  async bootstrapOwner() {
    throw new Error("not used");
  },
  async getOrganization(id) {
    return id === organizationId
      ? { id: organizationId, name: "LaunchRail E2E", slug: "launchrail-e2e" }
      : null;
  },
  async listAuditEvents(orgId, limit = 100, targetId) {
    return auditEvents
      .filter(
        (event) =>
          event.organizationId === orgId && (targetId === undefined || event.targetId === targetId),
      )
      .slice(0, limit);
  },
  async listMembers() {
    return [];
  },
  async resolveSession(token) {
    const user = sessions.get(token);
    return user === undefined ? null : toSessionUser(user);
  },
  async revokeSession(token) {
    sessions.delete(token);
    return true;
  },
  async signIn(email, password) {
    const user = users.find((candidate) => candidate.email === email.trim().toLowerCase());
    if (user === undefined || password !== e2ePassword) return null;
    const token = `${randomUUID().replaceAll("-", "")}abcdefghijk`;
    sessions.set(token, user);
    return {
      token,
      expiresAt: new Date(Date.now() + 3600_000),
      principal: toSessionUser(user),
    };
  },
  async updateMembershipRole() {
    throw new Error("not used");
  },
};

const projectStore = {
  async listProjects(query) {
    return [...projects.values()]
      .filter((project) => project.organizationId === query.organizationId && !project.archived)
      .map(({ archived: _archived, ...project }) => project);
  },
  async getProject(query) {
    const project = projects.get(query.projectId);
    if (
      project === undefined ||
      project.organizationId !== query.organizationId ||
      project.archived
    )
      throw new ProjectNotFoundError();
    const { archived: _archived, ...summary } = project;
    return summary;
  },
  async createProject(command) {
    const now = new Date();
    const project = {
      id: randomUUID(),
      organizationId: command.organizationId,
      name: command.configuration.name,
      repositoryUrl: command.configuration.repositoryUrl,
      defaultBranch: command.configuration.defaultBranch,
      dockerfilePath: command.configuration.dockerfilePath,
      healthCheckPath: command.configuration.healthCheckPath,
      healthCheckPort: command.configuration.healthCheckPort,
      runtimeConfig: command.configuration.runtimeConfig,
      environmentVariables: [],
      createdAt: now,
      updatedAt: now,
      version: 1,
      archived: false,
    };
    projects.set(project.id, project);
    const { archived: _archived, ...summary } = project;
    return summary;
  },
  async updateProject(command) {
    const existing = projects.get(command.projectId);
    if (
      existing === undefined ||
      existing.organizationId !== command.organizationId ||
      existing.archived
    )
      throw new ProjectNotFoundError();
    if (existing.version !== command.expectedVersion) {
      throw new ProjectConflictError("version_mismatch");
    }
    const updated = {
      ...existing,
      ...command.configuration,
      updatedAt: new Date(),
      version: existing.version + 1,
    };
    projects.set(updated.id, updated);
    const { archived: _archived, ...summary } = updated;
    return summary;
  },
  async archiveProject(command) {
    const existing = projects.get(command.projectId);
    if (
      existing === undefined ||
      existing.organizationId !== command.organizationId ||
      existing.archived
    )
      throw new ProjectNotFoundError();
    if (existing.version !== command.expectedVersion) {
      throw new ProjectConflictError("version_mismatch");
    }
    existing.archived = true;
    const { archived: _archived, ...summary } = existing;
    return summary;
  },
  async putEnvironmentVariable(command) {
    const existing = projects.get(command.projectId);
    if (
      existing === undefined ||
      existing.organizationId !== command.organizationId ||
      existing.archived
    )
      throw new ProjectNotFoundError();
    const now = new Date();
    const current = existing.environmentVariables.find((item) => item.name === command.name);
    const entry = {
      id: current?.id ?? randomUUID(),
      name: command.name,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    existing.environmentVariables = [
      ...existing.environmentVariables.filter((item) => item.name !== command.name),
      entry,
    ];
    return entry;
  },
  async deleteEnvironmentVariable(command) {
    const existing = projects.get(command.projectId);
    if (
      existing === undefined ||
      existing.organizationId !== command.organizationId ||
      existing.archived
    )
      throw new ProjectNotFoundError();
    const before = existing.environmentVariables.length;
    existing.environmentVariables = existing.environmentVariables.filter(
      (item) => item.name !== command.name,
    );
    if (existing.environmentVariables.length === before) {
      throw new ProjectConflictError("environment_variable_not_found");
    }
  },
};

const deploymentCreationStore = {
  async createDeployment(command) {
    const retrySource =
      command.retryOfDeploymentId === undefined
        ? undefined
        : deployments.get(command.retryOfDeploymentId);
    const projectId = command.projectId ?? retrySource?.projectId;
    const sourceRevision = command.sourceRevision ?? retrySource?.sourceRevision ?? activeRevision;
    const project = projectId === undefined ? undefined : projects.get(projectId);
    if (project === undefined || project.organizationId !== command.organizationId) {
      throw new Error("Project not found");
    }
    const deploymentId = seedDeployment(projectId, sourceRevision, "queued");
    return {
      deploymentId,
      organizationId: command.organizationId,
      projectId,
      sourceRevision,
      state: "queued",
      workItemId: randomUUID(),
      contractVersion: 1,
      kind: "deployment.claim",
    };
  },
};

const deploymentStore = {
  async listBuildLogs(query) {
    return buildLogs.get(query.deploymentId) ?? [];
  },
  async listHealthChecks(query) {
    return healthChecks.get(query.deploymentId) ?? [];
  },
  async getDeployment(query) {
    const item = deployments.get(query.deploymentId);
    if (item === undefined || item.organizationId !== query.organizationId) return null;
    return {
      deploymentId: item.deploymentId,
      projectId: item.projectId,
      sourceRevision: item.sourceRevision,
      state: item.state,
    };
  },
};

const transitionStore = {
  async listDeployments(query) {
    return [...deployments.values()]
      .filter(
        (item) =>
          item.organizationId === query.organizationId && item.projectId === query.projectId,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  },
  async listEvents(query) {
    return deploymentEvents.get(query.deploymentId) ?? [];
  },
  async promote(command) {
    const item = deployments.get(command.deploymentId);
    if (item === undefined) throw new Error("Missing deployment");
    item.state = "active";
    item.previewHostname = `d-${item.deploymentId}.localhost`;
    return {
      deploymentId: item.deploymentId,
      eventSequence: 2,
      from: "health_checking",
      idempotentReplay: false,
      to: "active",
      version: 2,
    };
  },
  async transition(command) {
    const item = deployments.get(command.deploymentId);
    if (item === undefined) throw new Error("Missing deployment");
    const from = item.state;
    item.state = command.to;
    if (command.to === "stopped" || command.to === "cancelling") item.previewHostname = null;
    recordAudit("deployment.transition", command.actorUserId, item.deploymentId, "deployment");
    return {
      deploymentId: item.deploymentId,
      eventSequence: 2,
      from,
      idempotentReplay: false,
      to: command.to,
      version: 2,
    };
  },
  async rollback(command) {
    const item = deployments.get(command.deploymentId);
    if (item === undefined) throw new Error("Missing deployment");
    const from = item.state;
    item.state = "rolling_back";
    recordAudit("deployment.rollback", command.actorUserId, item.deploymentId, "deployment");
    return {
      deploymentId: item.deploymentId,
      eventSequence: 2,
      from,
      idempotentReplay: false,
      to: "rolling_back",
      version: 2,
    };
  },
};

const webhookStore = {
  async list() {
    return webhookDeliveries;
  },
  async loadRetry(_orgId, deliveryId) {
    return webhookDeliveries.find((item) => item.deliveryId === deliveryId) ?? null;
  },
  async mark(command) {
    const delivery = webhookDeliveries.find((item) => item.deliveryId === command.deliveryId);
    if (delivery === undefined) throw new Error("Missing delivery");
    delivery.processingState = command.processingState;
    delivery.processingError = command.processingError ?? null;
    if (command.retry === true) delivery.attemptCount += 1;
    return delivery;
  },
  async record() {
    throw new Error("not used");
  },
};

const webhookTrigger = {
  async trigger() {
    return undefined;
  },
};

// Seed one active project with an active release (plus rollback failure feedback event) and one failed release for retry tests.
const seededProject = await projectStore.createProject({
  actorUserId: users[0].id,
  configuration: {
    defaultBranch: "main",
    dockerfilePath: "examples/apps/node/Dockerfile",
    healthCheckPath: "/",
    healthCheckPort: 3000,
    name: "Seeded Node Service",
    repositoryUrl: "https://github.com/zamuel66666/launchrail",
    runtimeConfig: {
      cpuMillicores: 500,
      memoryMegabytes: 512,
      processLimit: 128,
      readOnlyRootFilesystem: true,
    },
  },
  organizationId,
});
seedDeployment(seededProject.id, failedRevision, "deployment_failed", {
  createdAt: new Date("2026-10-12T09:50:00.000Z"),
  failureCategory: "health_unhealthy",
  failureMessage: "Health check returned HTTP 503",
});
seedDeployment(seededProject.id, activeRevision, "active", {
  createdAt: new Date("2026-10-12T10:00:00.000Z"),
  extraEvents: [
    {
      createdAt: new Date("2026-10-12T10:01:00.000Z"),
      fromState: "queued",
      kind: "state_changed",
      metadata: {},
      sequence: 2,
      toState: "active",
    },
    {
      createdAt: new Date("2026-10-12T10:02:00.000Z"),
      fromState: "rolling_back",
      kind: "rollback_failed",
      metadata: { errorCode: "rollback_unhealthy" },
      sequence: 3,
      toState: "active",
    },
  ],
});

const server = buildServer({
  identityStore,
  projectStore,
  deploymentCreationStore,
  deploymentStore,
  transitionStore,
  webhookStore,
  webhookTrigger,
  runtimeLogReader: async ({ deploymentId }) => runtimeLogs.get(deploymentId) ?? null,
  deploymentWakeup: async () => undefined,
  readinessCheck: async () => true,
  signInRateLimitMax: 100,
  webOrigin,
});

await server.listen({ host: "127.0.0.1", port: 4199 });
process.stdout.write("E2E API server listening on http://127.0.0.1:4199\n");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}
