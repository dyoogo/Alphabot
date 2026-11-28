import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import {
  AGENT_DEPARTMENTS,
  AGENT_TEMPLATES,
  type AgentDepartment,
} from "../../../shared/agent-templates";
import type { AgentStatus } from "../../../shared/ipc";
import { CreateAgentDialog } from "./CreateAgentDialog";

const status = {
  phase: "ready",
  cliVersion: null,
  auth: "unknown",
  capabilities: { chat: "unknown", browser: "unknown", computerUse: "unknown" },
  message: null,
  fullAccess: true,
} as unknown as AgentStatus;

describe("agent template catalog", () => {
  it("has unique ids and a populated, documented department for every specialist", () => {
    const ids = AGENT_TEMPLATES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const department of AGENT_DEPARTMENTS) {
      expect(
        AGENT_TEMPLATES.filter((item) => item.department === department).length,
        department,
      ).toBeGreaterThanOrEqual(4);
    }
    for (const item of AGENT_TEMPLATES.filter((entry) => entry.id !== "custom")) {
      expect(item.department, item.id).not.toBeNull();
      expect(item.name.length, item.id).toBeLessThanOrEqual(80);
      expect(item.role.length, item.id).toBeLessThanOrEqual(120);
      expect(item.instructions.length, item.id).toBeGreaterThan(80);
      expect(item.instructions.length, item.id).toBeLessThanOrEqual(2_000);
    }
  });

  it("keeps the honesty and authorization rules in every catalog specialist", () => {
    const original = new Set([
      "custom",
      "director",
      "architect",
      "developer",
      "researcher",
      "game",
      "graphics",
      "qa",
      "reviewer",
      "devops",
      "security",
    ]);
    for (const item of AGENT_TEMPLATES.filter((entry) => !original.has(entry.id))) {
      expect(item.instructions, item.id).toContain("Não invente resultados");
      expect(item.instructions, item.id).toContain("autorizados");
    }
    const unity = AGENT_TEMPLATES.find((item) => item.id === "unity");
    expect(unity?.instructions).toContain("ProjectVersion.txt");
    expect(unity?.instructions).toContain("apenas a compilação");
  });
});

describe("CreateAgentDialog specialist picker", () => {
  function open() {
    render(() => (
      <CreateAgentDialog
        defaultProvider="codex"
        status={status}
        busy={false}
        onCreate={vi.fn(async () => {})}
        onClose={vi.fn()}
      />
    ));
    return screen.getByRole("region", { name: "Suggestions" });
  }

  it("filters by department and search, and fills the editable form", () => {
    const panel = open();
    const total = AGENT_TEMPLATES.length - 1;
    expect(within(panel).getAllByRole("button")).toHaveLength(total);

    const games: AgentDepartment = "games";
    fireEvent.change(within(panel).getByRole("combobox", { name: "Department" }), {
      target: { value: games },
    });
    expect(within(panel).getAllByRole("button")).toHaveLength(
      AGENT_TEMPLATES.filter((item) => item.department === games).length,
    );
    expect(within(panel).queryByRole("button", { name: "Vulkan Engineer" })).toBeNull();

    fireEvent.input(within(panel).getByRole("searchbox", { name: "Search specialists" }), {
      target: { value: "photon" },
    });
    expect(
      within(panel)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([expect.stringContaining("Multiplayer Engineer")]);

    fireEvent.click(within(panel).getByRole("button", { name: "Multiplayer Engineer" }));
    expect((screen.getByDisplayValue("Alpha Multiplayer Engineer") as HTMLInputElement).value).toBe(
      "Alpha Multiplayer Engineer",
    );
    expect(screen.getByDisplayValue(/Photon/)).toBeTruthy();

    fireEvent.input(within(panel).getByRole("searchbox", { name: "Search specialists" }), {
      target: { value: "nothing-matches-this" },
    });
    expect(within(panel).queryAllByRole("button")).toHaveLength(0);
    expect(within(panel).getByText("No specialist matches.")).toBeTruthy();
  });
});
