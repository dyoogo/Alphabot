import { createMemo, createUniqueId, onCleanup, onMount } from "solid-js";
import type { BotAvatarShape } from "../../../shared/ipc";
import { attachAvatarGaze } from "../avatar-gaze";

// Silhouettes: the first eight come from the Apache-2.0 base; diamond, bean and shield are Alpha's.
const SILHOUETTES: Record<BotAvatarShape, string> = {
  blob: "M49 4C72 3 92 19 96 43C101 70 82 93 55 97C28 100 5 82 4 56C3 31 23 7 49 4Z",
  pebble: "M50 7C75 7 94 24 94 50S76 94 50 94 6 77 6 51 25 7 50 7Z",
  squircle: "M25 6H75C87 6 94 13 94 25V75C94 87 87 94 75 94H25C13 94 6 87 6 75V25C6 13 13 6 25 6Z",
  tablet: "M31 4H69C84 4 92 13 92 28V72C92 87 84 96 69 96H31C16 96 8 87 8 72V28C8 13 16 4 31 4Z",
  wedge: "M46 9C48 5 52 5 54 9L94 79C97 85 94 91 88 93C66 99 34 99 12 93C6 91 3 85 6 79L46 9Z",
  hex: "M26 5H74L96 27V73L74 95H26L4 73V27L26 5Z",
  cloud:
    "M23 33C29 17 47 10 62 18C77 15 91 26 91 42C101 54 96 72 84 78C79 92 61 97 49 89C34 97 16 89 14 74C1 66 2 47 15 40C16 37 19 35 23 33Z",
  teardrop: "M50 3C58 18 82 35 91 56C101 80 84 96 50 96S-1 80 9 56C18 35 42 18 50 3Z",
  diamond:
    "M50 4C54 4 57 6 60 9L91 40C96 45 96 55 91 60L60 91C55 96 45 96 40 91L9 60C4 55 4 45 9 40L40 9C43 6 46 4 50 4Z",
  bean: "M28 18H72C88 18 96 31 96 50S88 82 72 82H28C12 82 4 69 4 50S12 18 28 18Z",
  shield: "M50 4C62 10 78 12 90 12C92 40 88 76 50 96C12 76 8 40 10 12C22 12 38 10 50 4Z",
};

// Eye height per silhouette: narrow tops (wedge, teardrop, shield) look better with lower eyes.
const EYE_Y: Partial<Record<BotAvatarShape, number>> = {
  wedge: 62,
  teardrop: 60,
  shield: 46,
  bean: 50,
};

const furCache = new Map<BotAvatarShape, { base: string; light: string }>();

/** Sample each silhouette once; tapered-looking curved strands extend beyond its outline. */
function outlineFur(shape: BotAvatarShape) {
  const cached = furCache.get(shape);
  if (cached) return cached;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", SILHOUETTES[shape]);
  if (typeof path.getTotalLength !== "function") return { base: "", light: "" };
  const length = path.getTotalLength();
  const strands = Math.ceil(length / 0.8);
  let base = "";
  let light = "";
  for (let i = 0; i < strands; i++) {
    const at = (length * i) / strands;
    const p = path.getPointAtLength(at);
    const before = path.getPointAtLength((at + length - 0.4) % length);
    const after = path.getPointAtLength((at + 0.4) % length);
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const magnitude = Math.hypot(dx, dy) || 1;
    const nx = dy / magnitude;
    const ny = -dx / magnitude;
    const seed = Math.sin(i * 78.233 + 8.4) * 43758.5453;
    const variation = seed - Math.floor(seed);
    const reach = 2.2 + variation * 3.7;
    const curl = (variation - 0.5) * 2.4;
    const n = (value: number) => value.toFixed(2);
    const strand = `M${n(p.x - nx)} ${n(p.y - ny)}Q${n(p.x + nx * reach * 0.65 - ny * curl)} ${n(p.y + ny * reach * 0.65 + nx * curl)} ${n(p.x + nx * reach - ny * curl * 0.4)} ${n(p.y + ny * reach + nx * curl * 0.4)}`;
    base += strand;
    if (i % 3 === 0) light += strand;
  }
  const result = { base, light };
  furCache.set(shape, result);
  return result;
}

/** Long soft pile over the sewn character; blink, gaze and breathing use separate groups. */
export function AgentMark(props: { shape?: BotAvatarShape }) {
  const id = createUniqueId();
  const shape = () => props.shape ?? "blob";
  const eyeY = () => EYE_Y[shape()] ?? 48;
  const fur = createMemo(() => outlineFur(shape()));
  let element: SVGSVGElement | undefined;
  onMount(() => {
    if (element) {
      const detach = attachAvatarGaze(element);
      onCleanup(detach);
    }
  });
  return (
    <svg ref={element} aria-hidden="true" class="agent-mark" viewBox="0 0 100 100">
      <defs>
        <radialGradient id={`${id}-light`} cx="32%" cy="24%" r="82%">
          <stop offset="0" stop-color="#fff6e9" stop-opacity="0.55" />
          <stop offset="0.42" stop-color="#fff6e9" stop-opacity="0.13" />
          <stop offset="0.78" stop-color="#362039" stop-opacity="0.13" />
          <stop offset="1" stop-color="#21182c" stop-opacity="0.32" />
        </radialGradient>
        <radialGradient id={`${id}-face`}>
          <stop offset="0" stop-color="#fff2df" stop-opacity="0.22" />
          <stop offset="1" stop-color="#fff2df" stop-opacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-cheek`}>
          <stop offset="0" stop-color="#ffd4c3" stop-opacity="0.8" />
          <stop offset="1" stop-color="#ffc1b5" stop-opacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-button`} cx="35%" cy="25%" r="75%">
          <stop offset="0" stop-color="#51445a" />
          <stop offset="0.48" stop-color="#2c2335" />
          <stop offset="1" stop-color="#14111c" />
        </radialGradient>
        <pattern
          id={`${id}-fleece`}
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-12)"
        >
          <path
            d="M.4 8.5Q3 5 1.4.6M2.3 9.6Q6.5 5.8 5.2 1.2M7.6 10Q11.2 6.7 8.2 3M-.8 4.5Q2.4 1.4 2.1-1.2"
            fill="none"
            stroke="#fff7e9"
            stroke-opacity="0.32"
            stroke-width="0.34"
            stroke-linecap="round"
          />
          <path
            d="M1.8 8.2Q4.2 5.2 3.2 2.1M5.8 8.8Q8 6 6.7 3.2"
            fill="none"
            stroke="#20162b"
            stroke-opacity="0.12"
            stroke-width="0.36"
            stroke-linecap="round"
          />
        </pattern>
        <filter
          id={`${id}-fluff`}
          x="-10%"
          y="-10%"
          width="120%"
          height="120%"
          color-interpolation-filters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.38"
            numOctaves="2"
            seed="12"
            result="fibers"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="fibers"
            scale="3.8"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter
          id={`${id}-grain`}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          color-interpolation-filters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.88"
            numOctaves="2"
            stitchTiles="stitch"
            seed="8"
            result="noise"
          />
          <feColorMatrix
            in="noise"
            type="matrix"
            values=".15 .15 .15 0 .65 .15 .15 .15 0 .65 .15 .15 .15 0 .65 0 0 0 1 0"
          />
          <feComposite in2="SourceGraphic" operator="in" />
          <feBlend in="SourceGraphic" mode="multiply" />
        </filter>
        <clipPath id={`${id}-clip`}>
          <path d={SILHOUETTES[shape()]} />
        </clipPath>
      </defs>
      <ellipse class="agent-mark__shadow" cx="50" cy="97" rx="29" ry="3.5" />
      <g class="agent-mark__attention">
        <g class="agent-mark__body">
          <path class="agent-mark__fur" d={fur().base} />
          <path class="agent-mark__fur-light" d={fur().light} />
          <g filter={`url(#${id}-fluff)`}>
            <path class="agent-mark__halo" d={SILHOUETTES[shape()]} />
            <g filter={`url(#${id}-grain)`}>
              <path class="agent-mark__head" d={SILHOUETTES[shape()]} />
              <path d={SILHOUETTES[shape()]} fill={`url(#${id}-light)`} />
            </g>
            <path d={SILHOUETTES[shape()]} fill={`url(#${id}-fleece)`} />
          </g>
          <g clip-path={`url(#${id}-clip)`}>
            <path
              class="agent-mark__seam-shadow"
              d={SILHOUETTES[shape()]}
              transform="translate(5 5) scale(.9)"
            />
            <path
              class="agent-mark__seam"
              d={SILHOUETTES[shape()]}
              transform="translate(5 4.5) scale(.9)"
            />
            <ellipse cx="50" cy={eyeY() + 5} rx="36" ry="30" fill={`url(#${id}-face)`} />
            <ellipse
              class="agent-mark__cheek"
              fill={`url(#${id}-cheek)`}
              cx="23"
              cy={eyeY() + 12}
              rx="7.5"
              ry="4.5"
            />
            <ellipse
              class="agent-mark__cheek"
              fill={`url(#${id}-cheek)`}
              cx="77"
              cy={eyeY() + 12}
              rx="7.5"
              ry="4.5"
            />
            <g class="agent-mark__gaze">
              <g class="agent-mark__eyes">
                <path
                  class="agent-mark__brows"
                  d={`M29 ${eyeY() - 13}q7-4 14-1M57 ${eyeY() - 14}q7-3 14 1`}
                />
                <ellipse class="agent-mark__eye-rim" cx="36" cy={eyeY()} rx="7.7" ry="10.2" />
                <ellipse class="agent-mark__eye-rim" cx="64" cy={eyeY()} rx="7.7" ry="10.2" />
                <ellipse
                  class="agent-mark__eye"
                  cx="36"
                  cy={eyeY()}
                  rx="6.8"
                  ry="9.3"
                  fill={`url(#${id}-button)`}
                />
                <ellipse
                  class="agent-mark__eye"
                  cx="64"
                  cy={eyeY()}
                  rx="6.8"
                  ry="9.3"
                  fill={`url(#${id}-button)`}
                />
                <ellipse class="agent-mark__pupil" cx="34" cy={eyeY() - 3.5} rx="2" ry="2.7" />
                <ellipse class="agent-mark__pupil" cx="62" cy={eyeY() - 3.5} rx="2" ry="2.7" />
                <circle class="agent-mark__eye-glint" cx="38.3" cy={eyeY() + 4} r="0.9" />
                <circle class="agent-mark__eye-glint" cx="66.3" cy={eyeY() + 4} r="0.9" />
              </g>
            </g>
            <path class="agent-mark__nose" d={`M47 ${eyeY() + 11}q3-2 6 0l-3 3Z`} />
            <path class="agent-mark__smile" d={`M44 ${eyeY() + 17}q6 5 12 0`} />
          </g>
        </g>
      </g>
    </svg>
  );
}
