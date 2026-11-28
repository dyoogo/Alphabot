// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { BrowserDemoRecorder, demonstrationStep } from "./browser-demo";

describe("reviewed browser demonstrations", () => {
  it("drops URL secrets and rejects values or unsafe URL schemes", () => {
    const step = demonstrationStep({
      kind: "input",
      url: "https://example.com/private/customer?token=secret#abc",
      target: "input",
      label: "ignored",
    });
    expect(step.url).toBe("https://example.com");
    expect(step.label).toContain("não gravado");
    expect(() => demonstrationStep({ ...step, url: "file:///private", at: undefined })).toThrow();
    expect(() =>
      demonstrationStep({
        kind: "input",
        url: "https://example.com",
        target: "input",
        label: "field",
        value: "password",
      }),
    ).toThrow();
  });
  it("records only the selected tab, bounds steps and persists a draft before publishing", async () => {
    const persist = vi.fn(async () => {}),
      recorder = new BrowserDemoRecorder(persist);
    await recorder.start("p", "tab", "https://example.com/private");
    recorder.record("other", {
      kind: "click",
      url: "https://example.com",
      target: "button",
      label: "Click",
    });
    expect(recorder.current()?.steps).toHaveLength(1);
    for (let i = 0; i < 120; i++)
      recorder.record("tab", {
        kind: "click",
        url: "https://example.com",
        target: "button",
        label: "Click",
      });
    expect(recorder.current()?.steps).toHaveLength(100);
    expect(recorder.current()?.status).toBe("draft");
    await expect(recorder.stop("other-project")).rejects.toThrow();
    const draft = await recorder.stop("p");
    expect(draft?.status).toBe("draft");
    expect(draft?.skillId).toBeNull();
    expect(recorder.current()).toBeNull();
  });
});
