import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UndoDeleteNotice } from "@/components/undo-delete-notice";
import { rememberDelete, resetUndoableDelete } from "@/lib/undoable-delete";

// The module keeps the window; this is the line a person actually presses. A button
// that renders but calls nothing looks exactly like one that works.
afterEach(() => resetUndoableDelete());

describe("the line a delete leaves behind", () => {
  it("says the delete is done, and puts the row back when Undo is pressed", async () => {
    const restore = vi.fn(async () => {});
    rememberDelete({ key: "unit-1", label: "unit A-101", restore });

    render(<UndoDeleteNotice />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Deleted unit A-101. It is gone; Undo puts it back.",
    );

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));

    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Undo/ })).not.toBeInTheDocument(),
    );
  });

  it("shows nothing when no delete is waiting", () => {
    render(<UndoDeleteNotice />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
