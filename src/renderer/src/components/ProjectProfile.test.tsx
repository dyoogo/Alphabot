import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectProfile as Profile } from "../../../shared/project-intelligence";
import { ProjectProfile } from "./ProjectProfile";

const api = { projectInspect: vi.fn() };
const profile: Profile = {
  root: "C:/synthetic",
  scannedAt: "2026-11-28T00:00:00.000Z",
  entriesScanned: 42,
  truncated: false,
  languages: [{ name: "C#", files: 12 }],
  stacks: [
    {
      id: "unity",
      name: "Unity",
      evidence: "ProjectSettings/ProjectVersion.txt",
      version: "6000.0.32f1",
    },
  ],
  commands: [{ kind: "test", command: "dotnet test", source: "Game.csproj" }],
  git: true,
  ci: [],
  docs: [],
  sensitive: [".env"],
  skippedDirectories: ["Library"],
  warnings: ["Unity: run the Editor in batch mode."],
};

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(window, "openbot", { configurable: true, value: { agent: api } });
});

describe("ProjectProfile", () => {
  it("scans only on request and shows evidence, commands and sensitive files", async () => {
    api.projectInspect.mockResolvedValue(profile);
    render(() => <ProjectProfile projectId="p" />);
    expect(api.projectInspect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    await screen.findByText("Unity");
    expect(api.projectInspect).toHaveBeenCalledWith("p");
    expect(screen.getByText(/6000\.0\.32f1/)).toBeTruthy();
    expect(screen.getByText(/ProjectSettings\/ProjectVersion\.txt/)).toBeTruthy();
    expect(screen.getByText("dotnet test")).toBeTruthy();
    expect(screen.getByText(".env")).toBeTruthy();
    expect(screen.getByText(/not authorized or run automatically/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Analyze again" })).toBeTruthy();
  });

  it("shows a scan failure without hiding the button", async () => {
    api.projectInspect.mockRejectedValue(new Error("Unknown project."));
    render(() => <ProjectProfile projectId="missing" />);
    fireEvent.click(screen.getByRole("button", { name: "Analyze project" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Unknown project."));
    expect(screen.getByRole("button", { name: "Analyze project" })).toBeTruthy();
  });
});
