import { render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent, HiringNotice } from "../../../shared/ipc";
import { ProjectActivity } from "./ProjectActivity";

const notice: HiringNotice = {
  id: "1",
  at: "2026-11-27T19:00:00Z",
  projectId: "project-a",
  leaderId: "director",
  leaderName: "Director",
  agentId: "designer",
  agentName: "Designer",
  role: "UI design",
  bossName: "Director",
  modelId: "catalog-model",
  modelName: "Catalog model",
  reasoningEffort: "medium",
  skills: ["Accessible interfaces"],
  reason: "Review keyboard navigation",
};
const listeners = new Set<(event: AgentEvent) => void>();
const listener = (event: AgentEvent) => {
  for (const fn of listeners) fn(event);
};
const unsubscribe = vi.fn();
const originalApi = window.openbot;
const list = vi.fn();
function activity() {
  return render(() => (
    <ProjectActivity
      projectId="project-a"
      bots={[]}
      queues={{}}
      attentionBotIds={[]}
      workingBotIds={[]}
      onSelect={vi.fn()}
    />
  ));
}
beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  list.mockResolvedValue({ available: true, notices: [] });
  Object.defineProperty(window, "openbot", {
    configurable: true,
    value: {
      agent: {
        listHiringActivity: list,
        onEvent: (fn: typeof listener) => {
          if (fn) listeners.add(fn);
          return () => {
            if (fn) listeners.delete(fn);
            unsubscribe();
          };
        },
      },
    },
  });
});
afterEach(() =>
  Object.defineProperty(window, "openbot", { configurable: true, value: originalApi }),
);
describe("project hiring activity", () => {
  it("shows recorded facts as text, survives remount and disables deleted-agent navigation", async () => {
    list.mockResolvedValue({
      available: true,
      notices: [{ ...notice, reason: "<script>untrusted</script>" }],
    });
    const first = activity();
    await screen.findByText("hired", { exact: false });
    expect(screen.getByText("Catalog model")).toBeInTheDocument();
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Accessible interfaces")).toBeInTheDocument();
    expect(screen.getByText("Hiring reason: <script>untrusted</script>")).toBeInTheDocument();
    expect(document.querySelector(".activity-hire script")).toBeNull();
    expect(screen.getByRole("button", { name: "Open agent" })).toBeDisabled();
    first.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
    activity();
    await screen.findByText("Catalog model");
    expect(list).toHaveBeenLastCalledWith("project-a");
  });
  it("refreshes only for this project's committed hiring event", async () => {
    activity();
    await screen.findByText("No recorded hires yet");
    listener?.({ type: "hiring-changed", projectId: "other" });
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue({ available: true, notices: [notice] });
    listener?.({ type: "hiring-changed", projectId: "project-a" });
    await screen.findByText("Catalog model");
    expect(list).toHaveBeenCalledTimes(2);
  });
  it("reports unavailable history instead of fabricating an empty record", async () => {
    list.mockRejectedValue(new Error("Unavailable"));
    activity();
    await waitFor(() => expect(screen.getByText("Hiring history unavailable")).toBeInTheDocument());
    expect(screen.queryByText("No recorded hires yet")).toBeNull();
  });
});
