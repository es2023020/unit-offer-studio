import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { PasswordResetPanel, SetNewPasswordPanel } from "@/components/password-reset";

function form(container: HTMLElement): HTMLFormElement {
  const found = container.querySelector("form");
  if (!found) throw new Error("no form rendered");
  return found as HTMLFormElement;
}

describe("PasswordResetPanel", () => {
  it("sends the reset email to the trimmed address and says nothing about whether it exists", async () => {
    const requestReset = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<PasswordResetPanel onBack={() => {}} requestReset={requestReset} />);

    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "  name@company.com  " },
    });
    fireEvent.submit(form(container));

    await waitFor(() => expect(requestReset).toHaveBeenCalledTimes(1));
    expect(requestReset).toHaveBeenCalledWith("name@company.com");
    const notice = await screen.findByTestId("auth-notice");
    expect(notice.textContent).toContain("If an account exists for that address");
  });

  it("refuses to send for a blank or malformed address", async () => {
    const requestReset = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<PasswordResetPanel onBack={() => {}} requestReset={requestReset} />);

    fireEvent.submit(form(container));
    expect(requestReset).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Enter the work email");

    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "name@" } });
    fireEvent.submit(form(container));
    expect(requestReset).not.toHaveBeenCalled();
  });

  it("shows the failure instead of a sent notice when the request fails", async () => {
    const requestReset = vi.fn().mockRejectedValue(new Error("Email rate limit exceeded"));
    const { container } = render(<PasswordResetPanel onBack={() => {}} requestReset={requestReset} />);

    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "name@company.com" },
    });
    fireEvent.submit(form(container));

    expect((await screen.findByRole("alert")).textContent).toContain("rate limit");
    expect(screen.queryByTestId("auth-notice")).toBeNull();
  });
});

describe("SetNewPasswordPanel", () => {
  it("saves the password when both fields agree and reports done", async () => {
    const setPassword = vi.fn().mockResolvedValue(undefined);
    const onDone = vi.fn();
    const { container } = render(<SetNewPasswordPanel onDone={onDone} setPassword={setPassword} />);

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "correct horse" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "correct horse" },
    });
    fireEvent.submit(form(container));

    await waitFor(() => expect(setPassword).toHaveBeenCalledWith("correct horse"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("refuses a password shorter than eight characters", async () => {
    const setPassword = vi.fn().mockResolvedValue(undefined);
    const onDone = vi.fn();
    const { container } = render(<SetNewPasswordPanel onDone={onDone} setPassword={setPassword} />);

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "short" } });
    fireEvent.submit(form(container));

    expect(setPassword).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("at least 8 characters");
  });

  it("refuses when the confirmation does not match", async () => {
    const setPassword = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<SetNewPasswordPanel onDone={() => {}} setPassword={setPassword} />);

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "correct horse" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "correct hors" },
    });
    fireEvent.submit(form(container));

    expect(setPassword).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("do not match");
  });
});
