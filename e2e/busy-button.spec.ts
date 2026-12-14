import { expect, test } from "./fixtures";
import { installMock } from "./mock/install";

test("the busy sign-in button keeps focus and blocks repeat form submissions", async ({ page }) => {
  const login = Promise.withResolvers<void>();
  const { calls } = await installMock(page, { signedIn: false, waitBeforeLogin: login.promise });
  await page.goto("/");

  const username = page.getByLabel("Username");
  const password = page.getByLabel("Password");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const busyButton = page.getByRole("button", { name: "Signing in...", exact: true });
  const form = page.locator("form");

  await username.fill("example");
  await password.fill("wrong-password");
  await form.evaluate((element) => {
    let submitCount = 0;
    element.addEventListener("submit", () => {
      submitCount += 1;
      element.dataset.submitCount = String(submitCount);
    });
  });

  try {
    await password.press("Tab");
    await expect(signIn).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(busyButton).toBeFocused();
    await expect(busyButton).toHaveAttribute("aria-busy", "true");
    await expect(busyButton).toHaveAttribute("aria-disabled", "true");

    await busyButton.click({ force: true });
    await password.press("Enter");
    await expect(form).toHaveAttribute("data-submit-count", "1");
  } finally {
    login.resolve();
  }

  await expect(page.getByRole("main").getByRole("alert")).toContainText("Invalid username or password.");
  await expect(signIn).toBeEnabled();
  await expect(username).toHaveValue("example");
  expect(calls.filter((call) => call.path === "/api/v1/login")).toHaveLength(1);
});
