// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DeleteProjectConfirm } from "@/components/delete-project-confirm";

describe("the delete confirmation panel", () => {
  it("brings itself into view when it opens", () => {
    // The panel replaces the button in place, inside a header above a long page.
    // Off screen, the click looked like it did nothing - three probe rounds in a
    // row reported a dead button. This is the fix: the panel scrolls to itself.
    const scrolled: Array<unknown> = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, options?: unknown) {
      scrolled.push({ el: this, options });
    };
    try {
      render(
        <DeleteProjectConfirm
          busy={false}
          onCancel={() => {}}
          onConfirm={() => {}}
          projectName="Caesar"
        />,
      );
      expect(scrolled).toHaveLength(1);
      const target = (scrolled[0] as { el: Element }).el;
      expect(target).toBe(screen.getByTestId("delete-project-confirm"));
      expect((scrolled[0] as { options: { block: string } }).options.block).toBe("center");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("names the project and only deletes when the second button is pressed", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <DeleteProjectConfirm
        busy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
        projectName="Caesar"
      />,
    );
    const confirm = screen.getByRole("button", { name: /delete caesar permanently/i });
    expect(onConfirm).not.toHaveBeenCalled();
    // The name has to be typed: the button refuses until it is, because a project
    // takes its units, its offers and its files with it and cannot be undone.
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/type caesar to confirm/i), {
      target: { value: "Caesar" },
    });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
