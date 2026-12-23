import { expect, test } from "./fixtures";
import { installMock } from "./mock/install";

const SESSION_ENDED = "Your session ended. Sign in again to continue.";

test("a person whose session ended is told so, until they sign in again", async ({ page }) => {
  const mock = await installMock(page);
  await page.goto("/");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();

  mock.setFailingListItems("unauthorized");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText(SESSION_ENDED);

  const recheck = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/me");
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await (await recheck).finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(page.getByText(SESSION_ENDED)).toBeVisible();

  mock.setFailingListItems(false);
  await page.getByLabel("Username").fill("alice");
  await page.getByLabel("Password").fill("correct-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});

test("a first visit without a session shows no message about one", async ({ page }) => {
  await installMock(page, { signedIn: false });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});

test("signing out shows no message about an ended session", async ({ page }) => {
  await installMock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});

test("signing out of a session that already ended shows no message about it", async ({ page }) => {
  const mock = await installMock(page);
  await page.goto("/");
  await expect(page.getByText("Stub Item 1001")).toBeVisible();

  mock.endSession();
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});

test("a session that ends after a refused sign-out is reported as ended", async ({ page }) => {
  const mock = await installMock(page, { failingLogout: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The server had a problem.");

  mock.setFailingListItems("unauthorized");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toBeVisible();
});

test("a session that ended before another account was picked is reported as ended", async ({ page }) => {
  const mock = await installMock(page);
  await page.goto("/");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();

  mock.endSession();
  await page.getByRole("combobox", { name: "Account" }).selectOption({ label: "Beta (read only)" });

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});

test("a session that ended behind an error screen is reported as ended", async ({ page }) => {
  const mock = await installMock(page);
  await page.goto("/");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();

  mock.setFailingMe(true);
  mock.endSession();
  await page.reload();
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();

  mock.setFailingMe(false);
  await tryAgain.click();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toBeVisible();
});

test("a sign-out is not reported as an ended session by an older answer that arrives during it", async ({ page }) => {
  let releaseLogout = () => {};
  const mock = await installMock(page, {
    waitBeforeLogout: new Promise<void>((resolve) => {
      releaseLogout = resolve;
    }),
  });
  await page.goto("/");
  await expect(page.getByText("Page 1 of 2")).toBeVisible();

  mock.holdNextMeRequest();
  const heldRequest = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/me");
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const heldAnswer = (await heldRequest).response();
  await page.getByRole("button", { name: "Sign out" }).click();
  mock.endSession();
  mock.releaseNextMeRequest();
  await (await heldAnswer)?.finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  releaseLogout();

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
});
