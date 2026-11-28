import { ipcRenderer } from "electron";

let active = false,
  lastInput = 0,
  lastScroll = 0;
ipcRenderer.on("alpha:demo-state", (_event, value) => {
  active = value === true;
});
const selector = (element: Element) => {
  const tag = element.tagName.toLowerCase();
  // Attribute values can contain secrets; retain only tag, role and input type.
  const role = element.getAttribute("role") ?? "";
  return `${tag}${/^[a-z-]{1,30}$/.test(role) ? `[role="${role}"]` : ""}`;
};
function record(kind: "click" | "input" | "scroll", event: Event) {
  if (!active || !event.isTrusted || window !== window.top) return;
  const target = event.target instanceof Element ? event.target : null;
  if (
    target?.closest(
      'input[type="password"],input[type="hidden"],[autocomplete="one-time-code"],[autocomplete="current-password"],[autocomplete="new-password"]',
    )
  )
    return;
  if (kind === "input") {
    if (Date.now() - lastInput < 1000) return;
    lastInput = Date.now();
  }
  if (kind === "scroll") {
    if (Date.now() - lastScroll < 1000) return;
    lastScroll = Date.now();
  }
  // Never send values, page text, accessible labels or the document URL path.
  ipcRenderer.send("alpha:demo-event", {
    kind,
    url: location.origin,
    target: target ? selector(target) : "document",
    label:
      kind === "click"
        ? "Clicar no elemento"
        : kind === "scroll"
          ? "Rolar a página"
          : "Preencher manualmente",
  });
}
document.addEventListener("click", (event) => record("click", event), true);
document.addEventListener("input", (event) => record("input", event), true);
document.addEventListener("scroll", (event) => record("scroll", event), {
  capture: true,
  passive: true,
});
