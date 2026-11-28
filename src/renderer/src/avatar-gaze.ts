/** One pointer subscription for the renderer, shared by all mounted avatar SVGs. */
const avatars = new Set<SVGSVGElement>();
let pointer: { x: number; y: number } | null = null;
let frame: number | undefined;
let preference: MediaQueryList | undefined;

function neutral(element: SVGSVGElement) {
  element.style.removeProperty("--gaze-x");
  element.style.removeProperty("--gaze-y");
  element.style.removeProperty("--gaze-tilt");
}

function reset() {
  pointer = null;
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
  for (const avatar of avatars) neutral(avatar);
}

function update() {
  frame = undefined;
  if (!pointer || preference?.matches) return;
  const position = pointer;
  // Read all geometry before writing styles, and skip hidden/offscreen instances.
  const changes = [...avatars].map((element) => {
    const rect = element.getBoundingClientRect();
    if (
      rect.width < 1 ||
      rect.height < 1 ||
      rect.bottom < 0 ||
      rect.top > innerHeight ||
      rect.right < 0 ||
      rect.left > innerWidth
    )
      return { element, x: 0, y: 0 };
    const dx = position.x - (rect.left + rect.width / 2);
    const dy = position.y - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(distance / Math.max(100, rect.width * 1.4), 1);
    return {
      element,
      x: distance ? (dx / distance) * 3.6 * strength : 0,
      y: distance ? (dy / distance) * 2.6 * strength : 0,
    };
  });
  for (const { element, x, y } of changes) {
    element.style.setProperty("--gaze-x", `${x.toFixed(2)}px`);
    element.style.setProperty("--gaze-y", `${y.toFixed(2)}px`);
    element.style.setProperty("--gaze-tilt", `${(x * 0.55).toFixed(2)}deg`);
  }
}

function schedule() {
  if (pointer && !preference?.matches && frame === undefined) frame = requestAnimationFrame(update);
}

function move(event: PointerEvent) {
  if (preference?.matches) {
    if (pointer) reset();
    return;
  }
  if (event.pointerType === "touch") return;
  pointer = { x: event.clientX, y: event.clientY };
  schedule();
}

function leave(event: PointerEvent) {
  if (event.relatedTarget === null) reset();
}

function visibility() {
  if (document.hidden) reset();
}

/** Local renderer coordinates only: no OS tracking, timers, provider calls or persisted state. */
export function attachAvatarGaze(element: SVGSVGElement): () => void {
  if (avatars.size === 0) {
    preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    preference?.addEventListener("change", reset);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerout", leave);
    window.addEventListener("blur", reset);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
  }
  avatars.add(element);
  schedule();
  return () => {
    avatars.delete(element);
    neutral(element);
    if (avatars.size !== 0) return;
    reset();
    preference?.removeEventListener("change", reset);
    preference = undefined;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerout", leave);
    window.removeEventListener("blur", reset);
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("scroll", schedule, true);
  };
}
