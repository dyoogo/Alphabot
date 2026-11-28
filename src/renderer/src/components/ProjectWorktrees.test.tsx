import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeSnapshot } from "../../../shared/worktrees";
import { ProjectWorktrees } from "./ProjectWorktrees";

const api = { projectWorktrees: vi.fn(), projectWorktreeCommand: vi.fn() };
const snapshot: WorktreeSnapshot = {
  available: true,
  repo: "C:/work/game",
  base: "main",
  worktreeRoot: "C:/work/game.worktrees",
  worktrees: [
    {
      path: "C:/work/game",
      head: "a",
      branch: "main",
      detached: false,
      bare: false,
      locked: false,
      prunable: false,
      main: true,
      status: { changedFiles: 0, changes: [], ahead: 0, behind: 0 },
    },
    {
      path: "C:/work/game.worktrees/agent-dev",
      head: "b",
      branch: "agent/dev",
      detached: false,
      bare: false,
      locked: false,
      prunable: false,
      main: false,
      status: { changedFiles: 2, changes: [" M a.cs", "?? b.cs"], ahead: 3, behind: 1 },
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  api.projectWorktrees.mockResolvedValue(snapshot);
  Object.defineProperty(window, "openbot", { configurable: true, value: { agent: api } });
});

describe("ProjectWorktrees", () => {
  it("loads only when opened and shows branch state", async () => {
    render(() => <ProjectWorktrees projectId="p" />);
    expect(api.projectWorktrees).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Show worktrees" }));
    await screen.findByText("agent/dev");
    expect(api.projectWorktrees).toHaveBeenCalledWith("p");
    expect(screen.getByText(/2 changed · 3 ahead, 1 behind/)).toBeTruthy();
    // The main worktree cannot be removed from the panel.
    expect(screen.getAllByRole("button", { name: "Remove folder" })).toHaveLength(1);
  });

  it("creates a worktree, shows conflicts and reports refused removals", async () => {
    api.projectWorktreeCommand.mockImplementation(async (input: { action: string }) => {
      if (input.action === "conflicts")
        return { conflicts: { clean: false, conflicts: ["Assets/Player.cs"] } };
      if (input.action === "remove")
        throw new Error(
          "The branch has 3 commit(s) not in main. Integrate or review them first; nothing was removed.",
        );
      return { worktree: snapshot.worktrees[1] };
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(() => <ProjectWorktrees projectId="p" />);
    fireEvent.click(screen.getByRole("button", { name: "Show worktrees" }));
    await screen.findByText("agent/dev");

    fireEvent.input(screen.getByLabelText("New branch"), { target: { value: "agent/qa" } });
    fireEvent.click(screen.getByRole("button", { name: "Create worktree" }));
    await waitFor(() =>
      expect(api.projectWorktreeCommand).toHaveBeenCalledWith({
        action: "create",
        projectId: "p",
        branch: "agent/qa",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Check conflicts" }));
    await screen.findByText(/Conflicts with the base: Assets\/Player\.cs/);

    fireEvent.click(screen.getByRole("button", { name: "Remove folder" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("nothing was removed"),
    );
  });

  it("explains when the project is not a Git repository", async () => {
    api.projectWorktrees.mockResolvedValue({
      available: false,
      reason: "The project folder is not a Git repository (or Git is unavailable).",
      worktrees: [],
    });
    render(() => <ProjectWorktrees projectId="p" />);
    fireEvent.click(screen.getByRole("button", { name: "Show worktrees" }));
    await screen.findByText(/not a Git repository/);
  });
});
