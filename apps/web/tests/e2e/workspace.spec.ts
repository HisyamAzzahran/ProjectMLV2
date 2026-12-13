import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const screenshots = join(process.cwd(), "../../outputs/screenshots");
const screenshot = async (page: Page, folder: string, file: string) => {
  const directory = join(screenshots, folder);
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, file + ".png"), fullPage: true, animations: "disabled" });
};
const filters = async (page: Page, week = "4", model = "lstm") => {
  await page.getByRole("combobox", { name: "Observation horizon" }).selectOption(week);
  await page.getByRole("combobox", { name: "Prediction model" }).selectOption(model);
};

test("desktop advisor journey with real API responses", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error" && !message.text().includes("net::ERR_ABORTED")) pageErrors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400 && response.url().includes("/api/v1/")) failedRequests.push(response.url()); });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Academic Intelligence" })).toBeVisible();
  await expect(page.getByText("27,528", { exact: true }).first()).toBeVisible();
  await filters(page, "6", "gru");
  await page.getByRole("combobox", { name: "Academic module" }).selectOption("AAA");
  await expect(page.getByText("AAA · Week 6")).toBeVisible();
  await expect(page.getByText(/GRU · [a-f0-9]{12}/)).toBeVisible();
  await page.getByRole("link", { name: "Risk Monitoring", exact: true }).click();
  const rows = await (await request.get("/api/v1/students?week=6&model=gru&module=AAA&size=100")).json();
  const candidate = rows.items.find((row: { clicks: number; review: string }) => row.clicks >= 5 && row.review === "Unreviewed")
    ?? rows.items.find((row: { clicks: number }) => row.clicks >= 5);
  expect(candidate).toBeTruthy();
  await page.getByRole("textbox", { name: "Student or enrollment ID" }).fill(candidate.enrollment_id);
  await expect(page.getByRole("link", { name: candidate.enrollment_id, exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Quick review/ }).click();
  await expect(page.getByRole("dialog", { name: "Quick enrollment review" })).toBeVisible();
  await page.getByRole("link", { name: "Open full profile" }).click();
  await expect(page.getByRole("heading", { name: candidate.student })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Learning timeline" })).toBeVisible();
  await expect(page.getByText(/Integrated Gradients · raw logit/)).toBeVisible();
  await expect(page.locator(".heatmap canvas").first()).toBeVisible();
  await expect(page.locator("main .loading")).toHaveCount(0);
  await screenshot(page, "desktop", "enrollment-profile");
  await page.getByRole("link", { name: "Deep Learning Lab" }).click();
  await expect(page.getByRole("heading", { name: "Deep Learning Lab" })).toBeVisible();
  await page.getByRole("button", { name: "LSTM", exact: true }).click();
  await page.getByRole("button", { name: "Input gate", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Input gate", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "GRU", exact: true }).click();
  await page.getByRole("button", { name: "Reset gate", exact: true }).click();
  await page.getByRole("button", { name: "Score both sequences" }).click();
  await expect(page.getByText("Declining sequence", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Prediction Studio" }).click();
  const predictionSearch = page.getByRole("textbox", { name: "Search candidate IDs" });
  const enrollmentSelect = page.getByRole("combobox", { name: "Eligible enrollment" });
  await predictionSearch.fill(candidate.enrollment_id);
  await expect(enrollmentSelect.locator(`option[value="${candidate.enrollment_id}"]`)).toBeAttached();
  await enrollmentSelect.selectOption(candidate.enrollment_id);
  await expect(enrollmentSelect).toHaveValue(candidate.enrollment_id);
  await expect(page.getByRole("button", { name: "Run prediction", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Run prediction", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Risk estimate" })).toBeVisible();
  await page.getByRole("button", { name: "What-if" }).click();
  const editable = page.locator('input[type="number"]:not([readonly])').last();
  await expect(editable).toBeVisible();
  const clicks = Number(await editable.inputValue());
  await editable.fill(String(clicks + 20));
  await page.getByRole("button", { name: "Run what-if" }).click();
  await expect(page.getByRole("heading", { name: "Scenario comparison" })).toBeVisible();
  await page.getByRole("button", { name: "CSV batch" }).click();
  const template = await (await request.get("/api/v1/predictions/template?week=6")).body();
  await page.getByLabel("Observation CSV").setInputFiles({ name: "saews-input.csv", mimeType: "text/csv", buffer: template });
  await page.getByRole("button", { name: "Run batch prediction" }).click();
  await expect(page.getByRole("heading", { name: "Batch results" })).toBeVisible();
  await page.getByRole("link", { name: "Alert Simulator" }).click();
  await expect(page.getByRole("heading", { name: "Expected review workload" })).toBeVisible();
  await page.getByRole("slider", { name: "Risk threshold" }).fill(".67");
  await expect(page.getByText(/threshold 67.0%/)).toBeVisible();
  await page.getByRole("spinbutton", { name: "Maximum alerts", exact: true }).fill("20");
  await expect(page.getByRole("heading", { name: "Confusion matrix" })).toBeVisible();
  await page.goto(`/interventions?enrollment=${candidate.enrollment_id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (candidate.review === "Unreviewed") {
    await dialog.getByRole("button", { name: "Enable demo advisor" }).click();
    await dialog.getByRole("textbox", { name: "Review note", exact: true }).fill("Browser QA historical check-in.");
    await dialog.getByRole("button", { name: "Create case", exact: true }).click();
    await expect(page.getByText("Review case created.", { exact: true })).toBeVisible();
    await page.getByRole("row").filter({ hasText: candidate.enrollment_id }).getByRole("button", { name: "Open case" }).click();
  } else {
    await dialog.getByRole("button", { name: "Enable demo advisor" }).click();
  }
  await dialog.getByRole("combobox", { name: "Status", exact: true }).selectOption("Under Review");
  await dialog.getByRole("textbox", { name: "Support plan", exact: true }).fill("Discuss assignment planning.");
  await dialog.getByRole("button", { name: "Save case update" }).click();
  await expect(page.getByText("Case updated.", { exact: true })).toBeVisible();
  await page.goto("/interventions");
  await expect(page.getByRole("row").filter({ hasText: candidate.enrollment_id })).toContainText("Under Review");
  await page.getByRole("link", { name: "Risk Monitoring", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toBe("saews-enrollments.csv");
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(failedRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("responsive desktop, tablet and mobile screenshot review", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const overview = page.getByRole("heading", { name: "Academic Intelligence" });
  const sizes = [
    { width: 1920, height: 1080, folder: "desktop", file: "overview-1920" },
    { width: 1440, height: 900, folder: "desktop", file: "overview-1440" },
    { width: 1280, height: 800, folder: "desktop", file: "overview-1280" },
    { width: 820, height: 1180, folder: "tablet", file: "overview-820" },
    { width: 390, height: 844, folder: "mobile", file: "overview-390" },
  ];
  for (const { width, height, folder, file } of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(overview).toBeVisible();
    await expect(page.getByRole("heading", { name: "Weekly learning activity" })).toBeVisible();
    await expect(page.locator("main .recharts-surface")).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await screenshot(page, folder, file);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  await page.getByRole("dialog").getByRole("link", { name: "Student Explorer" }).click();
  await expect(page.getByRole("heading", { name: "Student Explorer" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toHaveCount(0);
  await screenshot(page, "mobile", "student-explorer");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { name: "Risk distribution" })).toBeVisible();
  await expect(page.locator("main .recharts-surface")).toHaveCount(3);
  await screenshot(page, "dark-mode", "overview-1440");
});

test("all core routes, command palette, empty state, and accessibility", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const routes = [
    ["/risk", "Risk Monitoring"], ["/students", "Student Explorer"], ["/cohorts", "Cohort Intelligence"],
    ["/interventions", "Intervention Center"], ["/alerts", "Alert Simulator"], ["/predict", "Prediction Studio"],
    ["/lab", "Deep Learning Lab"], ["/models", "Model Observatory"], ["/explain", "Explainable AI"],
    ["/reliability", "Model Reliability"], ["/experiments", "Experiment Registry"],
    ["/dataset", "Dataset Explorer"], ["/methodology", "Methodology"], ["/settings", "System Settings"],
  ] as const;
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [route, heading] of routes) {
    await page.goto(route);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator("main .loading")).toHaveCount(0);
    await expect(page.getByText("Unable to load this data", { exact: true })).toHaveCount(0);
    await screenshot(page, "desktop", route.slice(1));
  }
  await page.goto("/");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Search workspace" })).toBeVisible();
  await page.getByRole("textbox", { name: "Search pages and records" }).fill("risk monitoring");
  await page.getByRole("dialog").getByRole("button", { name: "Risk Monitoring" }).click();
  await page.getByRole("textbox", { name: "Student or enrollment ID" }).fill("NO_SUCH_ID");
  await expect(page.getByText("No matching records", { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Risk distribution" })).toBeVisible();
  const learningChart = page.locator("section").filter({ has: page.getByRole("heading", { name: "Weekly learning activity", exact: true }) });
  await learningChart.getByText("Chart data", { exact: true }).click();
  const imageDownload = page.waitForEvent("download");
  await learningChart.getByRole("button", { name: "Export chart SVG" }).click();
  expect((await imageDownload).suggestedFilename()).toBe("mean-weekly-recorded-clicks.svg");
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(row => ({ id: row.id, selectors: row.nodes.map(node => node.target) }))).toEqual([]);
  await page.route("**/api/v1/dashboard/overview**", route => route.fulfill({ status: 503, json: { detail: "Experiment artifact unavailable" } }));
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "Experiment artifact unavailable" })).toBeVisible();
});
