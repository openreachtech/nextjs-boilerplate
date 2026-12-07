import { expect, test } from "./fixtures";
import {
  collapseConsecutiveDuplicates,
  csrfTokenForVersion,
  INITIAL_CSRF_TOKEN,
  installMock,
} from "./mock/install";

test("SMOKE-1 signed-in user sees Home, accounts, and paginates list_items with CSRF and customer headers", async ({
  page,
}) => {
  const { calls } = await installMock(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("Signed in as alice")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveValue("1");
  await expect(page.getByText("Write access")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toContainText("Selected");
  await expect(page.getByRole("listitem").filter({ hasText: "Beta (read only)" })).toBeVisible();

  const previousButton = page.getByRole("button", { name: "Previous", exact: true });
  const nextButton = page.getByRole("button", { name: "Next", exact: true });

  await expect(page.getByText("Stub Item 1001")).toBeVisible();
  await expect(page.getByText("Showing 1 to 10 of 12")).toBeVisible();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await expect(previousButton).toBeDisabled();
  await expect(nextButton).toBeEnabled();

  await nextButton.click();
  await expect(page.getByText("Stub Item 1011")).toBeVisible();
  await expect(page.getByText("Showing 11 to 12 of 12")).toBeVisible();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(nextButton).toBeDisabled();
  await expect(previousButton).toBeEnabled();

  await previousButton.click();
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  const collapsed = collapseConsecutiveDuplicates(calls);
  expect(collapsed.filter((call) => call.path === "/api/v1/me")).toHaveLength(1);
  const itemCalls = collapsed.filter((call) => call.operation === "list_items");
  expect(itemCalls.map((call) => call.arguments)).toEqual([
    { limit: 10, offset: 0 },
    { limit: 10, offset: 10 },
    { limit: 10, offset: 0 },
  ]);
  for (const call of itemCalls) {
    expect(call.headers["x-customer-id"]).toBe("1");
    expect(call.headers["x-csrftoken"]).toBe(INITIAL_CSRF_TOKEN);
  }
});

test("SMOKE-2 switching to a read-only account reloads, sends its customer header on list_items, and explains read-only access", async ({
  page,
}) => {
  const { calls } = await installMock(page);
  await page.goto("/");

  const picker = page.getByRole("combobox", { name: "Account" });
  await expect(picker).toHaveValue("1");
  await picker.selectOption("2");

  await expect(picker).toHaveValue("2");
  await expect(page.getByText("Stub Item 1001")).toBeVisible();
  const badge = page.getByRole("button", { name: "Read only" });
  await expect(badge).toBeVisible();
  await badge.click();
  await expect(
    page.getByText("You can view this account. Creating or changing records needs write permission."),
  ).toBeVisible();

  expect(calls.some((call) => call.operation === "list_items" && call.headers["x-customer-id"] === "2")).toBe(true);
});

test("SMOKE-3 two consecutive login sessions rotate CSRF tokens and skip /me refetch after login", async ({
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
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  const sessionOneCollapsed = collapseConsecutiveDuplicates(calls);
  expect(sessionOneCollapsed.filter((call) => call.path === "/api/v1/me")).toHaveLength(1);
  const firstSessionItemCall = calls.find((call) => call.operation === "list_items");
  expect(firstSessionItemCall?.headers["x-csrftoken"]).toBe(csrfTokenForVersion(1));

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  const itemCallsBeforeSecondLogin = calls.filter((call) => call.operation === "list_items").length;
  await page.getByLabel("Username").fill("alice");
  await page.getByLabel("Password").fill("correct-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  const loginCalls = calls.filter((call) => call.path === "/api/v1/login");
  expect(loginCalls).toHaveLength(3);
  expect(loginCalls[1].headers["x-csrftoken"]).toBe(csrfTokenForVersion(0));
  expect(loginCalls[2].headers["x-csrftoken"]).toBe(csrfTokenForVersion(1));

  const secondSessionItemCalls = calls
    .filter((call) => call.operation === "list_items")
    .slice(itemCallsBeforeSecondLogin);
  expect(secondSessionItemCalls.length).toBeGreaterThanOrEqual(1);
  expect(secondSessionItemCalls[0].headers["x-csrftoken"]).toBe(csrfTokenForVersion(2));
});

test("SMOKE-4 signing out posts to /api/v1/logout with CSRF token and returns to Sign in", async ({ page }) => {
  const { calls } = await installMock(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const logoutCalls = calls.filter((call) => call.path === "/api/v1/logout");
  expect(logoutCalls).toHaveLength(1);
  expect(logoutCalls[0].headers["x-csrftoken"]).toBe(INITIAL_CSRF_TOKEN);
});

test("SMOKE-5 user with zero customer accounts sees the empty state and does not call list_items", async ({ page }) => {
  const { calls } = await installMock(page, { customers: [] });
  await page.goto("/");

  await expect(page.getByText("No customer account assigned")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveCount(0);
  expect(calls.filter((call) => call.operation === "list_items")).toHaveLength(0);
});

test("SMOKE-6 a server error on /api/v1/me shows an alert and recovers on retry", async ({ page }) => {
  const mock = await installMock(page, { failingMe: true });
  await page.goto("/");

  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server had a problem.");
  mock.setFailingMe(false);
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
});

test("SMOKE-7 an empty item list shows the empty state without a table", async ({ page }) => {
  await installMock(page, { itemCount: 0 });
  await page.goto("/");

  await expect(page.getByText("No items yet")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("SMOKE-8 a list_items server failure stays inside the items section and recovers on retry", async ({ page }) => {
  const mock = await installMock(page, { failingListItems: "server_error" });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server had a problem.");

  mock.setFailingListItems(false);
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByText("Stub Item 1001")).toBeVisible();
});

test("SMOKE-9 a 401 from list_items returns the app to Sign in and clears stored customer", async ({ page }) => {
  const mock = await installMock(page);
  await page.goto("/");

  const picker = page.getByRole("combobox", { name: "Account" });
  await picker.selectOption("2");
  await expect(picker).toHaveValue("2");
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  const storedBefore = await page.evaluate(() => window.localStorage.getItem("selectedCustomer:1"));
  expect(storedBefore).toBe("2");

  mock.setFailingListItems("unauthorized");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const storedAfter = await page.evaluate(() => window.localStorage.getItem("selectedCustomer:1"));
  expect(storedAfter).toBeNull();
});

test("SMOKE-10 returning to a stale tab resets items on same-customer user switch and hides stale data on visibility error", async ({
  page,
}) => {
  const mock = await installMock(page);
  await page.goto("/");

  await expect(page.getByText("Signed in as alice")).toBeVisible();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.getByText("Stub Item 1011")).toBeVisible();

  mock.setCurrentUser({ id: 2, username: "bob", email: "bob@example.com" }, [
    { id: 1, name: "Acme", can_write: true },
  ]);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await expect(page.getByText("Signed in as bob")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveValue("1");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  mock.setFailingMe(true);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await expect(page.getByRole("heading", { name: "Home" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server had a problem.");
});

test("SMOKE-11 unknown_action refusal on list_items shows a clear notice without a retry button", async ({ page }) => {
  await installMock(page, { failingListItems: "unknown_action" });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("The items list is not enabled on this server yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("SMOKE-12 401 on first load clears every stored selectedCustomer key", async ({ page }) => {
  await installMock(page, { signedIn: false });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.evaluate(() => {
    window.localStorage.setItem("selectedCustomer:1", "2");
    window.localStorage.setItem("selectedCustomer:99", "5");
    window.localStorage.setItem("unrelatedKey", "keep");
  });
  await page.reload();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const keys = await page.evaluate(() => ({
    one: window.localStorage.getItem("selectedCustomer:1"),
    ninetyNine: window.localStorage.getItem("selectedCustomer:99"),
    unrelated: window.localStorage.getItem("unrelatedKey"),
  }));
  expect(keys).toEqual({ one: null, ninetyNine: null, unrelated: "keep" });
});

test("SMOKE-13 a late 401 from a /me refetch started before sign-in does not kick out the new session", async ({
  page,
}) => {
  const mock = await installMock(page, { signedIn: false });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  mock.holdNextMeRequest();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => mock.calls.filter((call) => call.path === "/api/v1/me").length).toBeGreaterThanOrEqual(2);

  await page.getByLabel("Username").fill("alice");
  await page.getByLabel("Password").fill("correct-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  const lateMeResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/v1/me" && response.status() === 401,
  );
  mock.releaseNextMeRequest();
  await lateMeResponse;

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
});
