import { expect, test as base } from "@playwright/test";

export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const pageErrors: string[] = [];
      const dialogs: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("dialog", (dialog) => {
        dialogs.push(dialog.message());
        void dialog.dismiss();
      });
      await use();
      expect(pageErrors).toEqual([]);
      expect(dialogs).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
