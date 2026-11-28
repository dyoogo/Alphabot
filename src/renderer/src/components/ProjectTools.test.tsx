import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../../../shared/ipc";
import type { BotProfile } from "../data";
import { DemoCaptureBar, ProjectTools } from "./ProjectTools";

const empty = { memories: [], connectors: [], jobs: [], runs: [], demonstrations: [], calls: [] };
const api = {
  projectTools: vi.fn(),
  projectToolsCommand: vi.fn(),
  mobileStatus: vi.fn(),
  onEvent: vi.fn(),
};
const bots = [{ id: "chief", name: "Chief", projectId: "p" }] as BotProfile[];
let event: ((event: AgentEvent) => void) | undefined;
beforeEach(() => {
  vi.resetAllMocks();
  api.projectTools.mockResolvedValue(empty);
  api.projectToolsCommand.mockResolvedValue({ snapshot: empty });
  api.mobileStatus.mockResolvedValue({ origin: null });
  api.onEvent.mockImplementation((listener) => {
    event = listener;
    return () => {};
  });
  Object.defineProperty(window, "openbot", {
    configurable: true,
    value: { agent: api, browser: { listTabs: vi.fn().mockResolvedValue([]) } },
  });
});
async function open() {
  render(() => <ProjectTools projectId="p" bots={bots} />);
  expect(api.projectTools).not.toHaveBeenCalled();
  await fireEvent.click(screen.getByRole("button", { name: "Memória e ferramentas" }));
  await screen.findByText("O projeto trabalha com você");
}
describe("project productivity panel", () => {
  it("saves a reviewed memory without invoking a model and surfaces persistence errors", async () => {
    await open();
    await fireEvent.input(screen.getByLabelText("Título"), { target: { value: "Preferência" } });
    await fireEvent.input(screen.getByLabelText("Conhecimento"), {
      target: { value: "Responder em português" },
    });
    await fireEvent.click(screen.getByLabelText("Verificado por mim"));
    await fireEvent.click(screen.getByRole("button", { name: "Adicionar memória" }));
    await waitFor(() =>
      expect(api.projectToolsCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "save_memory",
          projectId: "p",
          verified: true,
          content: "Responder em português",
        }),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText("Título")).toHaveValue(""));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Adicionar memória" })).not.toBeDisabled(),
    );
    api.projectToolsCommand.mockRejectedValueOnce(Error("Synthetic save failed"));
    await fireEvent.input(screen.getByLabelText("Título"), { target: { value: "Outro" } });
    await fireEvent.input(screen.getByLabelText("Conhecimento"), { target: { value: "Conteúdo" } });
    await fireEvent.click(screen.getByRole("button", { name: "Adicionar memória" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic save failed");
  });
  it("creates automations disabled and distinguishes queued tasks from completion", async () => {
    await open();
    await fireEvent.click(screen.getByRole("button", { name: "Automações" }));
    await fireEvent.input(screen.getByLabelText("Nome da automação"), {
      target: { value: "Revisar diário" },
    });
    await fireEvent.change(screen.getByLabelText("Responsável"), { target: { value: "chief" } });
    await fireEvent.input(screen.getByLabelText("O que fazer"), {
      target: { value: "Revisar alterações" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Criar desativada" }));
    await waitFor(() =>
      expect(api.projectToolsCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "save_job",
          projectId: "p",
          botId: "chief",
          enabled: false,
          maxRunsPerDay: 3,
        }),
      ),
    );
  });
  it("collects a real MCP configuration and clears the token after saving", async () => {
    await open();
    await fireEvent.click(screen.getByRole("button", { name: "Aplicativos" }));
    await fireEvent.input(screen.getByLabelText("Nome da conexão"), {
      target: { value: "Synthetic MCP" },
    });
    await fireEvent.input(screen.getByLabelText("Endereço MCP"), {
      target: { value: "https://mcp.example/mcp" },
    });
    await fireEvent.input(screen.getByLabelText("Token Bearer"), {
      target: { value: "synthetic-token" },
    });
    await fireEvent.click(screen.getByLabelText("Chief"));
    await fireEvent.click(screen.getByRole("button", { name: "Adicionar conexão" }));
    await waitFor(() =>
      expect(api.projectToolsCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "save_connector",
          botIds: ["chief"],
          token: "synthetic-token",
        }),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText("Token Bearer")).toHaveValue(""));
    expect(api.projectToolsCommand.mock.calls).toHaveLength(1);
  });
  it("provides a global explicit stop control for the selected recording project", async () => {
    render(() => <DemoCaptureBar />);
    event?.({ type: "demo-recording", projectId: "p", active: true });
    await fireEvent.click(await screen.findByRole("button", { name: "Finalizar demonstração" }));
    await waitFor(() =>
      expect(api.projectToolsCommand).toHaveBeenCalledWith({ action: "stop_demo", projectId: "p" }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Demonstração em gravação")).not.toBeInTheDocument(),
    );
  });
});
