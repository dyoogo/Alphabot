import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent, ProjectTask } from "../../../shared/ipc";
import type { BotProfile } from "../data";
import { ProjectWork } from "./ProjectWork";

const api = {
  projectWork: vi.fn(),
  projectWorkCommand: vi.fn(),
  listModels: vi.fn(),
  onEvent: vi.fn(),
};
const bots = [
  { id: "chief", name: "Chief", projectId: "p", reportsTo: null },
  { id: "worker", name: "Worker", projectId: "p", reportsTo: "chief" },
  { id: "qa", name: "QA", projectId: "p", reportsTo: "chief" },
] as BotProfile[];
const initial = { policy: { modelOrder: [], hiring: "approval", maxAttempts: 2 }, tasks: [] };
let event: ((event: AgentEvent) => void) | undefined;
const unsubscribe = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  api.projectWork.mockResolvedValue(structuredClone(initial));
  api.listModels.mockResolvedValue([{ id: "synthetic-model", name: "Synthetic model" }]);
  api.projectWorkCommand.mockResolvedValue(initial);
  api.onEvent.mockImplementation((fn) => {
    event = fn;
    return unsubscribe;
  });
  Object.defineProperty(window, "openbot", { configurable: true, value: { agent: api } });
});
describe("ProjectWork UI", () => {
  it("registers an objective and criteria without executing a model or delegating", async () => {
    render(() => <ProjectWork projectId="p" bots={bots} />);
    await fireEvent.click(screen.getByRole("button", { name: "Tasks and decisions" }));
    await screen.findByText("Register task");
    await fireEvent.input(screen.getByLabelText("Objective"), { target: { value: "Fix queue" } });
    await fireEvent.input(screen.getByLabelText("Acceptance criteria, one per line"), {
      target: { value: "No stale item\nExit0 proof" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Register task" }));
    await waitFor(() => expect(api.projectWorkCommand).toHaveBeenCalledTimes(1));
    expect(api.projectWorkCommand.mock.calls[0][0]).toMatchObject({
      action: "create",
      projectId: "p",
      chiefId: "chief",
      assigneeId: "worker",
      reviewerId: "chief",
      criteria: ["No stale item", "Exit0 proof"],
      maxAttempts: 2,
    });
    expect(api.projectWorkCommand.mock.calls[0][0]).not.toHaveProperty("model");
  });
  it("saves explicit model/hiring policy, refreshes only project events and unsubscribes", async () => {
    const view = render(() => <ProjectWork projectId="p" bots={bots} />);
    await fireEvent.click(screen.getByRole("button", { name: "Tasks and decisions" }));
    await screen.findByText("Save policy");
    await fireEvent.change(screen.getByLabelText("Economical"), {
      target: { value: "synthetic-model" },
    });
    await fireEvent.change(screen.getByLabelText("Hiring"), { target: { value: "automatic" } });
    await fireEvent.click(screen.getByRole("button", { name: "Save policy" }));
    await waitFor(() =>
      expect(api.projectWorkCommand).toHaveBeenCalledWith({
        action: "configure",
        projectId: "p",
        policy: { modelOrder: ["synthetic-model"], hiring: "automatic", maxAttempts: 2 },
      }),
    );
    const calls = api.projectWork.mock.calls.length;
    event?.({ type: "work-changed", projectId: "other" });
    expect(api.projectWork).toHaveBeenCalledTimes(calls);
    event?.({ type: "work-changed", projectId: "p" });
    await waitFor(() => expect(api.projectWork.mock.calls.length).toBeGreaterThan(calls));
    view.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it("renders reports as text and keeps failed review visible", async () => {
    const task: ProjectTask = {
      id: "t",
      projectId: "p",
      chiefId: "chief",
      assigneeId: "worker",
      reviewerId: "qa",
      objective: "Check <script>task</script>",
      criteria: ["Exit0"],
      complexity: "low",
      maxAttempts: 2,
      status: "review",
      attempts: [],
      result: "<script>report</script>",
      evidence: ["<img onerror=bad>"],
      review: "",
      updatedAt: "2026-11-27",
      requestKey: "one",
    };
    api.projectWork.mockResolvedValue({ ...initial, tasks: [task] });
    api.projectWorkCommand.mockRejectedValue(Error("Execution still active"));
    render(() => <ProjectWork projectId="p" bots={bots} />);
    await fireEvent.click(screen.getByRole("button", { name: "Tasks and decisions" }));
    await screen.findByText("<script>report</script>");
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByText("Agent evidence is untrusted until reviewed.")).toBeInTheDocument();
    await fireEvent.input(screen.getByLabelText("Review reason"), { target: { value: "Checked" } });
    await fireEvent.click(screen.getByRole("button", { name: "Accept result" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Execution still active");
    expect(screen.getByText(task.objective)).toBeInTheDocument();
  });
  it("shows what a task waits for, disables delegation and sends dependencies on create", async () => {
    const base: ProjectTask = {
      id: "api",
      projectId: "p",
      chiefId: "chief",
      assigneeId: "worker",
      reviewerId: "qa",
      objective: "Build the API",
      criteria: ["Tests pass"],
      complexity: "low",
      maxAttempts: 2,
      status: "queued",
      attempts: [],
      result: "",
      evidence: [],
      review: "",
      updatedAt: "2026-11-28",
      requestKey: "api",
      dependsOn: [],
    };
    const dependent: ProjectTask = {
      ...base,
      id: "e2e",
      objective: "End-to-end test",
      status: "planned",
      requestKey: "e2e",
      dependsOn: ["api"],
    };
    api.projectWork.mockResolvedValue({ ...initial, tasks: [dependent, base] });
    render(() => <ProjectWork projectId="p" bots={bots} />);
    await fireEvent.click(screen.getByRole("button", { name: "Tasks and decisions" }));
    const waiting = await screen.findByText(/Waiting for/);
    expect(waiting.textContent).toContain("Build the API (");
    const card = waiting.closest("article") as HTMLElement;
    const delegate = [...card.querySelectorAll("button")].find((b) =>
      /Delegate/.test(b.textContent ?? ""),
    );
    expect(delegate).toBeDefined();
    expect(delegate?.disabled).toBe(true);

    await fireEvent.input(screen.getByLabelText("Objective"), { target: { value: "Docs" } });
    await fireEvent.input(screen.getByLabelText("Acceptance criteria, one per line"), {
      target: { value: "Docs build" },
    });
    const picker = screen.getByLabelText(
      "Depends on (must be accepted first)",
    ) as HTMLSelectElement;
    for (const option of picker.options) option.selected = option.value === "api";
    await fireEvent.change(picker);
    await fireEvent.click(screen.getByRole("button", { name: "Register task" }));
    await waitFor(() => expect(api.projectWorkCommand).toHaveBeenCalledTimes(1));
    expect(api.projectWorkCommand.mock.calls[0][0]).toMatchObject({
      action: "create",
      dependsOn: ["api"],
    });
  });
  it("sends a chosen category, shows its guidance and blocks delegating deterministic tasks", async () => {
    const routine: ProjectTask = {
      id: "lint",
      projectId: "p",
      chiefId: "chief",
      assigneeId: "worker",
      reviewerId: "qa",
      objective: "Run lint",
      criteria: ["Exit 0"],
      complexity: "low",
      maxAttempts: 2,
      status: "planned",
      attempts: [],
      result: "",
      evidence: [],
      review: "",
      updatedAt: "2026-11-28",
      requestKey: "lint",
      dependsOn: [],
      category: "deterministic",
    };
    api.projectWork.mockResolvedValue({ ...initial, tasks: [routine] });
    render(() => <ProjectWork projectId="p" bots={bots} />);
    await fireEvent.click(screen.getByRole("button", { name: "Tasks and decisions" }));
    const card = (await screen.findByText("Run lint")).closest("article") as HTMLElement;
    expect(card.textContent).toContain("Deterministic (no model)");
    const delegate = [...card.querySelectorAll("button")].find((b) =>
      /Delegate/.test(b.textContent ?? ""),
    );
    expect(delegate?.disabled).toBe(true);

    await fireEvent.change(screen.getByLabelText("Category"), { target: { value: "review" } });
    expect(screen.getByText(/Independent review only/)).toBeInTheDocument();
    expect((screen.getByLabelText("Complexity") as HTMLSelectElement).disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText("Objective"), { target: { value: "Review PR" } });
    await fireEvent.input(screen.getByLabelText("Acceptance criteria, one per line"), {
      target: { value: "Findings with lines" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Register task" }));
    await waitFor(() => expect(api.projectWorkCommand).toHaveBeenCalledTimes(1));
    expect(api.projectWorkCommand.mock.calls[0][0]).toMatchObject({
      action: "create",
      category: "review",
    });
  });
});
