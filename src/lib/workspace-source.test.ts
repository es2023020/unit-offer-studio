import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getServerWorkspacePayload,
  isServingFromServer,
  setServerWorkspacePayload,
  workspaceSourceMode,
} from "@/lib/workspace-source";
import { applyServerWorkspace, listProjects, type WorkspaceData } from "@/lib/workspace-store";

const STORAGE_KEY = "unit-offer-studio:source:v1";

const serverPayload = {
  users: [],
  invites: [],
  projects: [{ id: "project-from-server", name: "Server project" }],
  brochurePages: [],
  buildingTypes: [],
  buildings: [],
  projectDocuments: [],
  units: [],
  paymentPlans: [],
  offers: [],
  auditLogs: [],
  settings: { theme: "light", companyName: "Server Co" },
} as unknown as WorkspaceData;

function reset(): void {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/app");
  vi.unstubAllEnvs();
  setServerWorkspacePayload(null);
}

describe("workspace source flag", () => {
  beforeEach(reset);

  it("defaults to the local path when nothing is set", () => {
    expect(workspaceSourceMode()).toBe("local");
  });

  it("reads the build variable", () => {
    vi.stubEnv("VITE_WORKSPACE_SOURCE", "server");
    expect(workspaceSourceMode()).toBe("server");
  });

  it("lets the stored key win over the build variable", () => {
    vi.stubEnv("VITE_WORKSPACE_SOURCE", "server");
    window.localStorage.setItem(STORAGE_KEY, "local");
    expect(workspaceSourceMode()).toBe("local");
  });

  it("lets the query parameter win over the stored key", () => {
    window.localStorage.setItem(STORAGE_KEY, "local");
    window.history.replaceState({}, "", "/app?workspaceSource=server");
    expect(workspaceSourceMode()).toBe("server");
  });

  it("treats anything it does not recognise as local", () => {
    window.localStorage.setItem(STORAGE_KEY, "servers");
    vi.stubEnv("VITE_WORKSPACE_SOURCE", "yes please");
    window.history.replaceState({}, "", "/app?workspaceSource=remote");
    expect(workspaceSourceMode()).toBe("local");
  });
});

describe("server rows as the source of truth", () => {
  beforeEach(reset);

  it("serves the server's projects once they are applied", () => {
    expect(isServingFromServer()).toBe(false);

    applyServerWorkspace(serverPayload);

    expect(isServingFromServer()).toBe(true);
    expect(getServerWorkspacePayload()).not.toBeNull();
    expect(listProjects().map((project) => project.id)).toEqual(["project-from-server"]);
  });

  it("goes back to the browser's copy when the server payload is cleared", () => {
    applyServerWorkspace(serverPayload);
    setServerWorkspacePayload(null);

    expect(isServingFromServer()).toBe(false);
    expect(listProjects().some((project) => project.id === "project-from-server")).toBe(false);
  });
});
