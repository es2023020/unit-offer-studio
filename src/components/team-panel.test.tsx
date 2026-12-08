import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  inviteByEmail: vi.fn(),
  createAgent: vi.fn(),
  listTeam: vi.fn(),
  setAgentActive: vi.fn(),
  removeMember: vi.fn(),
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

  it("still creates an account with a password when the admin asks for that instead", async () => {    mocks.createAgent.mockResolvedValue({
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

  it("shows a deactivated member as deactivated, and offers to bring them back", async () => {
    mocks.listTeam.mockResolvedValue({
      members: [
        {
          user_id: "u1",
          email: "a@one.test",
          name: "A",
          role: "admin",
          created_at: "2026-12-01",
          active: true,
        },
        {
          user_id: "u2",
          email: "b@one.test",
          name: "B",
          role: "agent",
          created_at: "2026-12-02",
          active: false,
        },
      ],
      you: "u1",
      role: "admin",
    });

    render(<TeamPanel />);

    expect(await screen.findByText(/Deactivated, cannot sign in/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reactivate/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Deactivate" })).toBeNull();
  });

  it("shows the row as deactivated as soon as the account is switched off", async () => {
    const active = {
      members: [
        {
          user_id: "u1",
          email: "a@one.test",
          name: "A",
          role: "admin",
          created_at: "2026-12-01",
          active: true,
        },
        {
          user_id: "u2",
          email: "b@one.test",
          name: "B",
          role: "agent",
          created_at: "2026-12-02",
          active: true,
        },
      ],
      you: "u1",
      role: "admin",
    };
    const deactivated = {
      ...active,
      members: [active.members[0]!, { ...active.members[1]!, active: false }],
    };
    mocks.listTeam.mockResolvedValueOnce(active).mockResolvedValue(deactivated);
    mocks.setAgentActive.mockResolvedValue({ user_id: "u2", active: false });
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<TeamPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));

    await waitFor(() => expect(mocks.setAgentActive).toHaveBeenCalledWith("u2", false));
    expect(await screen.findByText(/Deactivated, cannot sign in/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reactivate/ })).toBeTruthy();
  });

  it("removes a member for good once the admin confirms", async () => {
    const team = {
      members: [
        { user_id: "u1", email: "a@one.test", name: "A", role: "admin", created_at: "2026-12-01", active: true },
        { user_id: "u2", email: "b@one.test", name: "B", role: "agent", created_at: "2026-12-02", active: true },
      ],
      you: "u1",
      role: "admin",
    };
    const after = { ...team, members: [team.members[0]!] };
    mocks.listTeam.mockResolvedValueOnce(team).mockResolvedValue(after);
    mocks.removeMember.mockResolvedValue({ user_id: "u2", removed: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<TeamPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));

    await waitFor(() => expect(mocks.removeMember).toHaveBeenCalledWith("u2"));
    await waitFor(() => expect(screen.getByText("1 member")).toBeTruthy());
  });
});
