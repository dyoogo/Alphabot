import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachAvatarGaze } from "./avatar-gaze";

const disposers: Array<() => void> = [];
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let media: MediaQueryList & { matches: boolean };

function avatar(left = 100) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  document.body.append(svg);
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
    x: left,
    y: 100,
    left,
    top: 100,
    width: 40,
    height: 40,
    right: left + 40,
    bottom: 140,
    toJSON: () => ({}),
  });
  disposers.push(attachAvatarGaze(svg));
  return svg;
}

function move(x: number, y: number, pointerType = "mouse") {
  const event = new MouseEvent("pointermove", { clientX: x, clientY: y });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  window.dispatchEvent(event);
}

function flush() {
  const pending = [...frames.values()];
  frames.clear();
  for (const callback of pending) callback(0);
}

beforeEach(() => {
  frames = new Map();
  nextFrame = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  media = Object.assign(new EventTarget(), {
    matches: false,
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
  }) as unknown as MediaQueryList;
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
});

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("avatar pointer gaze", () => {
  it("looks toward the pointer with bounded travel and coalesces rapid moves", () => {
    const element = avatar();
    move(200, 180);
    move(1000, 700);
    expect(frames.size).toBe(1);
    flush();
    const x = Number.parseFloat(element.style.getPropertyValue("--gaze-x"));
    const y = Number.parseFloat(element.style.getPropertyValue("--gaze-y"));
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThanOrEqual(3.6);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThanOrEqual(2.6);
    move(0, 0);
    flush();
    expect(Number.parseFloat(element.style.getPropertyValue("--gaze-x"))).toBeLessThan(0);
    expect(Number.parseFloat(element.style.getPropertyValue("--gaze-y"))).toBeLessThan(0);
  });

  it("shares the subscription and removes it and any pending frame after the last avatar unmounts", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const first = avatar();
    const second = avatar(300);
    expect(add.mock.calls.filter(([name]) => name === "pointermove")).toHaveLength(1);
    move(800, 500);
    flush();
    expect(second.style.getPropertyValue("--gaze-x")).not.toBe("");
    disposers.shift()?.();
    expect(first.style.getPropertyValue("--gaze-x")).toBe("");
    move(600, 400);
    expect(frames.size).toBe(1);
    disposers.shift()?.();
    expect(frames.size).toBe(0);
    expect(remove.mock.calls.some(([name]) => name === "pointermove")).toBe(true);
    move(800, 500);
    expect(frames.size).toBe(0);
  });

  it("centers the eyes on window exit or blur, while movement between app elements keeps the gaze", () => {
    const element = avatar();
    move(900, 600);
    flush();
    window.dispatchEvent(new MouseEvent("pointerout", { relatedTarget: document.body }));
    expect(element.style.getPropertyValue("--gaze-x")).not.toBe("");
    window.dispatchEvent(new MouseEvent("pointerout", { relatedTarget: null }));
    expect(element.style.getPropertyValue("--gaze-x")).toBe("");
    move(900, 600);
    flush();
    window.dispatchEvent(new Event("blur"));
    expect(element.style.getPropertyValue("--gaze-y")).toBe("");
  });

  it("ignores touch and stops tracking immediately when reduced motion is selected", () => {
    const element = avatar();
    move(800, 600, "touch");
    expect(frames.size).toBe(0);
    move(800, 600);
    flush();
    expect(element.style.getPropertyValue("--gaze-x")).not.toBe("");
    media.matches = true;
    media.dispatchEvent(new Event("change"));
    expect(element.style.getPropertyValue("--gaze-x")).toBe("");
    move(0, 0);
    expect(frames.size).toBe(0);
  });
});
