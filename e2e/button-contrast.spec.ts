import type { Locator } from "@playwright/test";

import { expect, test } from "./fixtures";
import { installMock } from "./mock/install";

const MINIMUM_CONTRAST = 4.5;

function measure(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element);
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("No canvas to read the colors from.");

    const luminanceOf = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
        const share = channel / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };

    const [darker, lighter] = [luminanceOf(style.color), luminanceOf(style.backgroundColor)].toSorted((a, b) => a - b);
    return {
      fill: style.backgroundColor,
      opacity: style.opacity,
      contrast: (lighter + 0.05) / (darker + 0.05),
    };
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const variant of ["primary", "danger"] as const) {
    test(`the label of a ${variant} button stays readable under the pointer in the ${colorScheme} scheme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await installMock(page, { signedIn: false });
      await page.goto("/");

      const button = page.getByRole("button", { name: "Sign in", exact: true });
      await button.evaluate((element, name) => {
        element.setAttribute("class", (element.getAttribute("class") ?? "").replaceAll("primary", name));
      }, variant);
      await button.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      const atRest = await measure(button);
      await button.hover();
      await expect.poll(async () => (await measure(button)).fill).not.toBe(atRest.fill);
      await button.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));

      const underPointer = await measure(button);
      expect(underPointer.opacity).toBe("1");
      expect(underPointer.contrast).toBeGreaterThanOrEqual(MINIMUM_CONTRAST);
    });
  }
}
