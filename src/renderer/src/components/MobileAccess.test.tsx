import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileAccess } from "./MobileAccess";

const stopped = { running: false, origin: null, port: null, devices: [] };
const running = {
  running: true,
  origin: "https://synthetic-alpha.trycloudflare.com",
  port: 32145,
  devices: [],
};
const api = {
  mobileStatus: vi.fn(),
  mobileStart: vi.fn(),
  mobileStop: vi.fn(),
  mobilePair: vi.fn(),
  mobileRevoke: vi.fn(),
  listProjects: vi.fn(),
};
beforeEach(() => {
  vi.resetAllMocks();
  api.mobileStatus.mockResolvedValue(stopped);
  api.mobileStart.mockResolvedValue(running);
  api.mobileStop.mockResolvedValue(stopped);
  api.listProjects.mockResolvedValue([{ id: "p", name: "Project" }]);
  api.mobilePair.mockResolvedValue({
    url: `${running.origin}/#pair=${"a".repeat(48)}`,
    expiresAt: "2026-11-28T01:00:00Z",
  });
  Object.defineProperty(window, "openbot", {
    configurable: true,
    value: { agent: api, openUrl: vi.fn() },
  });
});
describe("MobileAccess", () => {
  it("starts a relay only after a user action and displays a locally encoded project-scoped QR", async () => {
    render(() => <MobileAccess />);
    expect(api.mobileStart).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "Connect phone" }));
    await screen.findByRole("dialog");
    await fireEvent.click(screen.getByRole("button", { name: "Connect Android app by QR code" }));
    await screen.findByText("Pair a phone");
    expect(api.mobileStart).toHaveBeenCalledWith({ mode: "relay" });
    await fireEvent.click(screen.getByLabelText("Project"));
    await fireEvent.click(screen.getByRole("button", { name: "Create pairing link" }));
    await waitFor(() =>
      expect(api.mobilePair).toHaveBeenCalledWith({ projectIds: ["p"], canSend: false }),
    );
    const image = await screen.findByAltText("Scan this QR code in the Alpha Studio Android app");
    expect(image.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(image.getAttribute("src") ?? "")).toContain("<svg");
    expect(window.openbot.openUrl).not.toHaveBeenCalled();
    await fireEvent.click(
      screen.getByRole("button", { name: "Stop access and revoke all devices" }),
    );
    await waitFor(() =>
      expect(screen.queryByAltText("Scan this QR code in the Alpha Studio Android app")).toBeNull(),
    );
    expect(api.mobileStop).toHaveBeenCalledOnce();
  });
  it("requires an explicit send grant and revokes a paired device without hiding backend errors", async () => {
    api.mobileStatus.mockResolvedValue({
      ...running,
      devices: [
        {
          id: "phone",
          name: "My phone",
          canSend: false,
          projectIds: ["p"],
          pairedAt: "2026-11-27",
        },
      ],
    });
    api.mobileRevoke.mockRejectedValue(Error("Stop in progress"));
    render(() => <MobileAccess />);
    await fireEvent.click(screen.getByRole("button", { name: "Connect phone" }));
    await screen.findByText("My phone");
    await fireEvent.click(screen.getByLabelText("Project"));
    await fireEvent.click(screen.getByLabelText("Allow sending messages (can start model turns)"));
    await fireEvent.click(screen.getByRole("button", { name: "Create pairing link" }));
    await waitFor(() =>
      expect(api.mobilePair).toHaveBeenCalledWith({ projectIds: ["p"], canSend: true }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Revoke device" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stop in progress");
    expect(screen.getByText("My phone")).toBeInTheDocument();
  });
});
