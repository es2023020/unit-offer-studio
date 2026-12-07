import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  inviteByEmail: vi.fn(),
  createAgent: vi.fn(),
  listTeam: vi.fn(),
}));

vi.mock("@/lib/team", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/team")>();
  return { ...actual, ...mocks };
});

import { TeamPanel } from "@/components/team-panel";

const ADMIN = { members: [], you: "admin@company.com", role: "admin" as const };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listTeam.mockResolvedValue(ADMIN);
});

function formByTestId(testId: string): HTMLFormElement {
  return screen.getByTestId(testId) as HTMLFormElement;
}

async function renderAdmin() {
  mocks.listTeam.mockResolvedValue(ADMIN);
  render(<TeamPanel />);
  await waitFor(() => expect(screen.getByTestId("invite-form")).toBeTruthy());
}

describe("TeamPanel", () => {
  it("invites by email by default and does not create an account with a password", async () => {
    mocks.inviteByEmail.mockResolvedValue({ invited: "sara@company.com" });
    await renderAdmin();

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Sara Adel" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sara@company.com" } });
    fireEvent.submit(formByTestId("invite-form"));

    await waitFor(() => expect(mocks.inviteByEmail).toHaveBeenCalledTimes(1));
    expect(mocks.inviteByEmail).toHaveBeenCalledWith({
      email: "sara@company.com",
      name: "Sara Adel",
    });
    expect(mocks.createAgent).not.toHaveBeenCalled();
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("Invitation sent to sara@company.com");
  });

  it("refuses to send an invitation with no address", async () => {
    await renderAdmin();

    fireEvent.submit(formByTestId("invite-form"));

    expect(mocks.inviteByEmail).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Enter the email address");
  });

  it("reports a refused invitation instead of falling back to a password account", async () => {
    mocks.inviteByEmail.mockRejectedValue(new Error("Email address is not allowed"));
    await renderAdmin();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sara@company.com" } });
    fireEvent.submit(formByTestId("invite-form"));

    expect((await screen.findByRole("alert")).textContent).toContain("not allowed");
    expect(mocks.createAgent).not.toHaveBeenCalled();
  });

  it("still creates an account with a password when the admin asks for that instead", async () => {
    mocks.createAgent.mockResolvedValue({
      user_id: "u1",
      email: "omar@company.com",
      role: "agent",
    });
    await renderAdmin();

    fireEvent.click(screen.getByTestId("use-password-instead"));
    const passwordForm = await screen.findByTestId("password-form");

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "omar@company.com" } });
    fireEvent.submit(passwordForm);

    await waitFor(() => expect(mocks.createAgent).toHaveBeenCalledTimes(1));
    expect(mocks.createAgent.mock.calls[0]![0]).toMatchObject({ email: "omar@company.com" });
    expect(mocks.inviteByEmail).not.toHaveBeenCalled();
  });
});
