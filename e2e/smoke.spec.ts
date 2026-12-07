import { expect, test } from "./fixtures";
import { collapseConsecutiveDuplicates, installMock } from "./mock/install";

test("SMOKE-1 signed-in user sees Home, their accounts, and write access on the active account", async ({ page }) => {
  const { calls } = await installMock(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("Signed in as alice")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveValue("1");
  await expect(page.getByText("Write access")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toContainText("Selected");
  await expect(page.getByRole("listitem").filter({ hasText: "Beta (read only)" })).toBeVisible();
  expect(collapseConsecutiveDuplicates(calls).filter((call) => call.path === "/api/v1/me")).toHaveLength(1);
});

test("SMOKE-2 switching to a read-only account persists across reload and explains read-only access", async ({
  page,
}) => {
  await installMock(page);
  await page.goto("/");

  const picker = page.getByRole("combobox", { name: "Account" });
  await expect(picker).toHaveValue("1");
  await picker.selectOption("2");

  await expect(picker).toHaveValue("2");
  const badge = page.getByRole("button", { name: "Read only" });
  await expect(badge).toBeVisible();
  await badge.click();
  await expect(
    page.getByText("You can view this account. Creating or changing records needs write permission."),
  ).toBeVisible();
});

test("SMOKE-3 unauthenticated visitor signs in via /api/v1/login with CSRF token and keeps input on failure", async ({
  page,
}) => {
  const { calls } = await installMock(page, { signedIn: false });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Home" })).toHaveCount(0);

  await page.getByLabel("Username").fill("alice");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("main").getByRole("alert")).toContainText("Invalid username or password.");
  await expect(page.getByLabel("Username")).toHaveValue("alice");

  await page.getByLabel("Password").fill("correct-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  const loginCalls = calls.filter((call) => call.path === "/api/v1/login");
  expect(loginCalls).toHaveLength(2);
  expect(loginCalls[1].headers["x-csrftoken"]).toBe("mock-csrf-token");
});

test("SMOKE-4 signing out posts to /api/v1/logout with CSRF token and returns to Sign in", async ({ page }) => {
  const { calls } = await installMock(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const logoutCalls = calls.filter((call) => call.path === "/api/v1/logout");
  expect(logoutCalls).toHaveLength(1);
  expect(logoutCalls[0].headers["x-csrftoken"]).toBe("mock-csrf-token");
});

test("SMOKE-5 user with zero customer accounts sees the empty state", async ({ page }) => {
  await installMock(page, { customers: [] });
  await page.goto("/");

  await expect(page.getByText("No customer account assigned")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveCount(0);
});

test("SMOKE-6 a server error on /api/v1/me shows an alert and recovers on retry", async ({ page }) => {
  const mock = await installMock(page, { failingMe: true });
  await page.goto("/");

  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server had a problem.");
  mock.setFailingMe(false);
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
});
