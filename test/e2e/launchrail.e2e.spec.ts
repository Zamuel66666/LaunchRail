import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const axeSource = readFileSync(resolve(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");
const e2ePassword = "e2e-launchrail-password-2026";
const manualCommitSha = "d".repeat(40);

async function checkAccessibilityAndOverflow(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.evaluate(axeSource);
  const results = await page.evaluate(async () => {
    const win = window as unknown as {
      axe: {
        run: (
          context: Document,
          options: { runOnly: { type: string; values: string[] } },
        ) => Promise<{ violations: Array<{ id: string; help: string; nodes: unknown[] }> }>;
      };
    };
    const report = await win.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      violations: report.violations,
    };
  });
  expect(results.overflow, `Horizontal overflow detected at ${width}px`).toBe(false);
  expect(results.violations, `Axe violations at ${width}px`).toEqual([]);
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to LaunchRail" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(e2ePassword);
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByRole("heading", { name: /Welcome,/ })).toBeVisible();
  await page.getByRole("link", { name: /Open project workspace/ }).click();
  await expect(page.getByRole("heading", { name: "Configure applications safely" })).toBeVisible();
}

test.describe("LaunchRail end-to-end browser and accessibility suite", () => {
  test("passes WCAG 2.1 AA, keyboard skip link, and responsive overflow checks on public routes", async ({
    page,
  }) => {
    for (const route of ["/", "/demo", "/sign-in", "/projects"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await checkAccessibilityAndOverflow(page, 1280, 800);
      await checkAccessibilityAndOverflow(page, 390, 844);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press("Enter");
    const activeId = await page.evaluate(() => document.activeElement?.id ?? "");
    expect(activeId).toBe("main-content");
  });

  test("handles unavailable API and invalid sign-in cleanly", async ({ page }) => {
    await page.route("http://localhost:4199/v1/auth/session", (route) => route.abort());
    await page.goto("/projects");
    await expect(
      page.getByRole("heading", { name: "LaunchRail API is unavailable" }),
    ).toBeVisible();
    await page.unroute("http://localhost:4199/v1/auth/session");

    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill("owner@e2e.launchrail.test");
    await page.getByLabel("Password").fill("wrong-password-123456");
    await page.getByRole("button", { name: "Sign in securely" }).click();
    await expect(page.getByText("Email or password is incorrect")).toBeVisible();
  });

  test("exercises owner project CRUD, validation focus, write-only secrets, timeline, logs, controls, and webhook retry", async ({
    page,
  }) => {
    await signIn(page, "owner@e2e.launchrail.test");
    await expect(page.getByRole("heading", { name: "Seeded Node Service" })).toBeVisible();

    // Open new project form, submit invalid name to verify focus moves to first invalid field
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByLabel("Project name")).toBeFocused();
    await expect(page.getByLabel("Project name")).toHaveAttribute("aria-invalid", "true");

    // Create a second project
    await page.getByLabel("Project name").fill("Browser Acceptance App");
    await page
      .getByLabel("GitHub repository URL")
      .fill("https://github.com/zamuel66666/launchrail");
    await page.getByLabel("Dockerfile path").fill("examples/apps/healthy/Dockerfile");
    await page.getByLabel("Health-check path").fill("/");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByText("Browser Acceptance App was created.")).toBeVisible();

    // Archive confirmation Escape dismissal + focus return, then confirm archive
    const createdCard = page.locator("article.project-card", { hasText: "Browser Acceptance App" });
    const archiveButton = createdCard.getByRole("button", { name: "Archive project" });
    await archiveButton.click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(archiveButton).toBeFocused();
    await archiveButton.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archive project" }).click();
    await expect(page.getByText("Browser Acceptance App was archived.")).toBeVisible();

    // Secret management: write-only clearing and Escape dismissal on removal
    const seededCard = page.locator("article.project-card", { hasText: "Seeded Node Service" });
    await seededCard.locator("summary", { hasText: "Environment variables" }).click();
    await seededCard.getByLabel("Variable name").fill("APP_CANARY");
    await seededCard.getByLabel("New value").fill("super-secret-canary-value");
    await seededCard.getByRole("button", { name: "Save encrypted variable" }).click();
    await expect(
      seededCard.getByText("APP_CANARY was saved. Its value will not be shown again."),
    ).toBeVisible();
    await expect(seededCard.getByLabel("New value")).toHaveValue("");
    await expect(page.locator("body")).not.toContainText("super-secret-canary-value");

    const removeButton = seededCard.getByRole("button", { name: "Remove" });
    await removeButton.click();
    await expect(seededCard.getByRole("alertdialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(removeButton).toBeFocused();
    await removeButton.click();
    await seededCard.getByRole("button", { name: "Remove variable" }).click();
    await expect(seededCard.getByText("APP_CANARY was removed.")).toBeVisible();

    // Deployment timeline: deploy exact commit, view health/build/runtime/activity/audit, test confirmation Escape, retry failed
    await seededCard.locator("summary", { hasText: "Deployment timeline" }).click();
    await seededCard.getByLabel("Deploy exact commit").fill(manualCommitSha);
    await seededCard.getByRole("button", { name: "Deploy revision" }).click();
    await expect(seededCard.getByText(manualCommitSha.slice(0, 12))).toBeVisible();

    const activeEntry = seededCard.locator("li", { hasText: "aaaaaaaaaaaa" }).first();
    await activeEntry.locator("summary", { hasText: "Health checks" }).click();
    await expect(activeEntry.getByText(/Passed · HTTP 200/)).toBeVisible();

    await activeEntry.locator("summary", { hasText: "Build logs" }).click();
    await expect(activeEntry.getByText(/Step 1\/2 : FROM/)).toBeVisible();

    await activeEntry.locator("summary", { hasText: "Runtime logs" }).click();
    await expect(activeEntry.getByText(/Node example ready on port 3000/)).toBeVisible();

    await activeEntry.locator("summary", { hasText: "Activity" }).click();
    await expect(
      activeEntry.getByText(/The previous release failed its health check/),
    ).toBeVisible();

    await activeEntry.locator("summary", { hasText: "Operator audit" }).click();
    await expect(activeEntry.getByText(/deployment create · succeeded/)).toBeVisible();

    // Confirmation Escape + focus return on rollback button
    const rollbackButton = activeEntry.getByRole("button", { name: "Roll back" });
    await rollbackButton.click();
    await expect(seededCard.getByRole("alertdialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rollbackButton).toBeFocused();

    // Retry failed deployment
    const failedEntry = seededCard.locator("li", { hasText: "bbbbbbbbbbbb" }).first();
    await failedEntry.getByRole("button", { name: "Retry" }).click();
    await expect(seededCard.locator("li", { hasText: "bbbbbbbbbbbb" })).toHaveCount(2);

    // Webhook deliveries panel and operator retry
    await page.locator("summary", { hasText: "GitHub webhook deliveries" }).click();
    await expect(page.getByText(/failed · push · verified · attempt 1/)).toBeVisible();
    await page.getByRole("button", { name: "Retry delivery" }).click();
    await expect(page.getByText(/processed · push · verified · attempt 2/)).toBeVisible();

    // Full expanded workspace accessibility & overflow check
    await checkAccessibilityAndOverflow(page, 1280, 800);
    await checkAccessibilityAndOverflow(page, 390, 844);
  });

  test("hides mutating and audit controls from viewer role while passing accessibility checks", async ({
    page,
  }) => {
    await signIn(page, "viewer@e2e.launchrail.test");
    await expect(page.getByRole("heading", { name: "Seeded Node Service" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New project" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit settings" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Archive project" })).toHaveCount(0);
    await expect(page.locator("summary", { hasText: "GitHub webhook deliveries" })).toHaveCount(0);

    const seededCard = page.locator("article.project-card", { hasText: "Seeded Node Service" });
    await seededCard.locator("summary", { hasText: "Deployment timeline" }).click();
    await expect(seededCard.getByRole("button", { name: "Deploy revision" })).toHaveCount(0);
    await expect(seededCard.getByRole("button", { name: "Roll back" })).toHaveCount(0);
    await expect(seededCard.getByRole("button", { name: "Stop" })).toHaveCount(0);
    await expect(seededCard.getByRole("button", { name: "Retry" })).toHaveCount(0);
    await expect(seededCard.locator("summary", { hasText: "Operator audit" })).toHaveCount(0);
    await expect(
      seededCard.getByText("Your role has read-only access to this project."),
    ).toBeVisible();

    await checkAccessibilityAndOverflow(page, 1280, 800);
    await checkAccessibilityAndOverflow(page, 390, 844);
  });
});
