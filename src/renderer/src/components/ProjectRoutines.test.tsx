import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AgentEvent,
  OPENCODE_MODEL_PREFIX,
  type RoutineInspection,
} from "../../../shared/ipc";
import { ProjectRoutines } from "./ProjectRoutines";

const api = {
  inspectRoutines: vi.fn(),
  listBots: vi.fn(),
  authorizeRoutine: vi.fn(),
  revokeRoutineAuthorization: vi.fn(),
  chooseRoutineRunner: vi.fn(),
  startRoutine: vi.fn(),
  cancelRoutine: vi.fn(),
  readRoutineLog: vi.fn(),
  onEvent: vi.fn(),
};
const initial: RoutineInspection = {
  projectId: "p",
  folder: "/synthetic",
  runner: "/tools/bun",
  fingerprint: "a".repeat(64),
  blocked: false,
  scripts: [
    { id: "lint", command: "eslint .", before: "prepare lint" },
    { id: "build", command: "vite build" },
  ],
  runs: [],
};
let listener: ((event: AgentEvent) => void) | undefined;
const unsubscribe = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  listener = undefined;
  api.inspectRoutines.mockResolvedValue(structuredClone(initial));
  api.startRoutine.mockResolvedValue(null);
  api.listBots.mockResolvedValue([
    { id: "chief", name: "Director", model: "gpt-5.6-luna", projectId: "p", reportsTo: null },
  ]);
  api.authorizeRoutine.mockResolvedValue(undefined);
  api.revokeRoutineAuthorization.mockResolvedValue(undefined);
  api.chooseRoutineRunner.mockResolvedValue(undefined);
  api.onEvent.mockImplementation((fn) => {
    listener = fn;
    return unsubscribe;
  });
  Object.defineProperty(window, "openbot", { configurable: true, value: { agent: api } });
});
async function panel() {
  const result = render(() => <ProjectRoutines projectId="p" />);
  await fireEvent.click(screen.getByRole("button", { name: "Open local routines" }));
  return result;
}
describe("local routine controls", () => {
  it("does not offer unsupported OpenCode chiefs for automatic routines", async () => {
    api.listBots.mockResolvedValue([
      {
        id: "acp",
        name: "ACP chief",
        model: `${OPENCODE_MODEL_PREFIX}fixture`,
        projectId: "p",
        reportsTo: null,
      },
    ]);
    await panel();
    await screen.findByRole("option", { name: "No project chief available" });
    await fireEvent.click(screen.getByRole("checkbox", { name: /Code style/ }));
    expect(screen.getByRole("button", { name: "Review and authorize chief" })).toBeDisabled();
  });
  it("requests a persistent grant only for the selected chief and exact reviewed steps", async () => {
    await panel();
    const button = await screen.findByRole("button", { name: "Review and authorize chief" });
    expect(button).toBeDisabled();
    await fireEvent.click(screen.getByRole("checkbox", { name: /Code style/ }));
    await fireEvent.change(screen.getByRole("combobox", { name: "Maximum runs per hour" }), {
      target: { value: "1" },
    });
    await fireEvent.click(button);
    expect(api.authorizeRoutine).toHaveBeenCalledExactlyOnceWith({
      projectId: "p",
      chiefBotId: "chief",
      fingerprint: initial.fingerprint,
      scripts: ["lint"],
      maxRunsPerHour: 1,
    });
    expect(screen.queryByText("Authorized workflow")).toBeNull();
  });
  it("shows stale grants and revokes without sending a command or changing the project", async () => {
    api.inspectRoutines.mockResolvedValue({
      ...initial,
      authorization: {
        id: "grant",
        chiefBotId: "chief",
        fingerprint: "old",
        scripts: ["lint"],
        approvedAt: "2026-11-27",
        maxRunsPerHour: 3,
      },
      authorizationValid: false,
    });
    await panel();
    await screen.findByText("Authorization needs review");
    await fireEvent.click(screen.getByRole("button", { name: "Revoke authorization" }));
    expect(api.revokeRoutineAuthorization).toHaveBeenCalledExactlyOnceWith("p");
    expect(api.startRoutine).not.toHaveBeenCalled();
  });
  it("requires explicit selection and sends only ids plus reviewed fingerprint", async () => {
    await panel();
    const start = await screen.findByRole("button", { name: "Review and run" });
    expect(start).toBeDisabled();
    expect(api.startRoutine).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("checkbox", { name: /Code style/ }));
    await fireEvent.click(start);
    expect(api.startRoutine).toHaveBeenCalledExactlyOnceWith({
      projectId: "p",
      fingerprint: initial.fingerprint,
      scripts: ["lint"],
    });
    await waitFor(() => expect(start).not.toBeDisabled());
    expect(screen.queryByText("Passed")).toBeNull();
  });
  it("blocks planning and missing runners, and shows setup action", async () => {
    api.inspectRoutines.mockResolvedValue({ ...initial, blocked: true, runner: null });
    await panel();
    await screen.findByText("Planning mode blocks local commands.");
    expect(screen.getByRole("checkbox", { name: /Code style/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Review and run" })).toBeDisabled();
    await fireEvent.click(screen.getByRole("button", { name: "Choose installed Bun" }));
    expect(api.chooseRoutineRunner).toHaveBeenCalledWith("p");
  });
  it("shows failed and skipped separately, reads captured text safely and reports start errors", async () => {
    api.inspectRoutines.mockResolvedValue({
      ...initial,
      runs: [
        {
          id: "r",
          projectId: "p",
          folder: initial.folder,
          startedAt: "2026-11-27T20:00:00Z",
          finishedAt: "2026-11-27T20:00:01Z",
          status: "failed",
          steps: [
            {
              id: "lint",
              command: "eslint .",
              status: "failed",
              exitCode: 7,
              output: "<script>bad</script>",
              truncated: true,
            },
            {
              id: "build",
              command: "vite build",
              status: "skipped",
              exitCode: null,
              output: "",
              truncated: false,
            },
          ],
        },
      ],
    });
    api.readRoutineLog.mockResolvedValue("<script>untrusted log</script>");
    await panel();
    await screen.findByText(/Build: Not executed/);
    expect(screen.getByText(/Code style: Failed/)).toHaveTextContent("exit 7");
    expect(screen.getByText("Log capture limited to 2 MiB.")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Read captured log" }));
    expect(await screen.findByRole("textbox", { name: "Captured log" })).toHaveValue(
      "<script>untrusted log</script>",
    );
    expect(document.querySelector(".project-routines script")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Choose installed Bun" })).not.toBeDisabled(),
    );
    api.startRoutine.mockRejectedValue(new Error("Scripts changed"));
    await fireEvent.click(screen.getByRole("checkbox", { name: /Code style/ }));
    await fireEvent.click(screen.getByRole("button", { name: "Review and run" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Scripts changed");
  });
  it("refreshes project events and cancels without claiming completion early", async () => {
    api.inspectRoutines.mockResolvedValue({
      ...initial,
      runs: [
        {
          id: "running",
          projectId: "p",
          folder: initial.folder,
          startedAt: "2026-11-27T20:00:00Z",
          finishedAt: null,
          status: "running",
          steps: [
            {
              id: "lint",
              command: "eslint .",
              status: "running",
              exitCode: null,
              output: "",
              truncated: false,
            },
          ],
        },
      ],
    });
    const rendered = await panel();
    const cancel = await screen.findByRole("button", { name: "Cancel routine" });
    listener?.({ type: "routine-changed", projectId: "other" });
    expect(api.inspectRoutines).toHaveBeenCalledTimes(1);
    listener?.({ type: "routine-changed", projectId: "p" });
    await waitFor(() => expect(api.inspectRoutines).toHaveBeenCalledTimes(2));
    await fireEvent.click(cancel);
    expect(api.cancelRoutine).toHaveBeenCalledWith("running");
    expect(
      within(screen.getByRole("dialog", { name: "Project checks" })).queryByText("Cancelled"),
    ).toBeNull();
    rendered.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
