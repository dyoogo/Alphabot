import { createSignal } from "solid-js";

export type ConversationBackground = "studio" | "aurora" | "plain";
interface Appearance {
  background: ConversationBackground;
  reactions: boolean;
  textMotion: boolean;
  fontSize: number;
  wallpaperIntensity: number;
}
const KEY = "alpha.conversationAppearance";
const defaults: Appearance = {
  background: "studio",
  reactions: true,
  textMotion: true,
  fontSize: 15,
  wallpaperIntensity: 0.7,
};
function read(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      background: ["studio", "aurora", "plain"].includes(saved?.background)
        ? saved.background
        : defaults.background,
      reactions: typeof saved?.reactions === "boolean" ? saved.reactions : true,
      textMotion: typeof saved?.textMotion === "boolean" ? saved.textMotion : true,
      fontSize: [14, 15, 17].includes(saved?.fontSize) ? saved.fontSize : 15,
      wallpaperIntensity:
        typeof saved?.wallpaperIntensity === "number" && Number.isFinite(saved.wallpaperIntensity)
          ? Math.min(1, Math.max(0, saved.wallpaperIntensity))
          : 0.7,
    };
  } catch {
    return defaults;
  }
}
export const [appearance, setAppearanceState] = createSignal<Appearance>(read());
export function updateAppearance(patch: Partial<Appearance>) {
  const next = { ...appearance(), ...patch };
  setAppearanceState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Still usable for this window. */
  }
}
const accents = ["#bba4f4", "#7cd1ba", "#e9bc7c", "#e4a4bb", "#8fc8ea"];
export function projectAccent(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return accents[hash % accents.length] ?? accents[0];
}
export function projectStyle(id: string) {
  const color = projectAccent(id);
  return { "--project-accent": color, "--project-soft": `${color}16` };
}
