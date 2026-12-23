import type { ComponentProps, MouseEvent, ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import Button from "@/components/Button";

describe("Button", () => {
  it("announces the busy state and renders the busy label without native disabled", () => {
    const html = renderToStaticMarkup(<Button busy busyLabel="Saving">Save</Button>);

    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain(' disabled=');
    expect(html).toContain(">Saving</button>");
  });

  it("keeps native disabled when explicitly disabled", () => {
    const html = renderToStaticMarkup(<Button disabled>Save</Button>);

    expect(html).toContain(' disabled=""');
  });

  it.each(["primary", "danger"] as const)("changes the fill of a %s button under the pointer, never its opacity", (variant) => {
    const html = renderToStaticMarkup(<Button variant={variant}>Save</Button>);

    expect(html).toContain(`hover:bg-${variant}-fill-hover`);
    expect(html).not.toContain("hover:opacity");
  });

  it("cancels the default action and skips onClick while busy", () => {
    const onClick = vi.fn();
    const preventDefault = vi.fn();
    const event = { preventDefault } as unknown as MouseEvent<HTMLButtonElement>;
    const button: ReactElement<ComponentProps<"button">> = Button({ busy: true, onClick });

    button.props.onClick?.(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("forwards an idle click without cancelling it", () => {
    const onClick = vi.fn();
    const preventDefault = vi.fn();
    const event = { preventDefault } as unknown as MouseEvent<HTMLButtonElement>;
    const button: ReactElement<ComponentProps<"button">> = Button({ onClick });

    button.props.onClick?.(event);

    expect(onClick).toHaveBeenCalledExactlyOnceWith(event);
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
