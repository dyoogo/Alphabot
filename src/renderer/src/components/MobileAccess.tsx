import { createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { MobileStatus, ProjectSummary } from "../../../shared/ipc";
import { pairingQrDataUrl } from "../../../shared/qr-code";
import { t } from "../i18n";
export function MobileAccess() {
  const [open, setOpen] = createSignal(false),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  const [status, setStatus] = createSignal<MobileStatus>({
    running: false,
    origin: null,
    port: null,
    devices: [],
  });
  const [projects, setProjects] = createSignal<ProjectSummary[]>([]),
    [selected, setSelected] = createSignal<string[]>([]),
    [canSend, setCanSend] = createSignal(false);
  const [origin, setOrigin] = createSignal(""),
    [pair, setPair] = createSignal<{ url: string; expiresAt: string } | null>(null);
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLElement | undefined;
  async function refresh() {
    try {
      setStatus(await window.openbot.agent.mobileStatus());
      const nextProjects = await window.openbot.agent.listProjects();
      setProjects(nextProjects);
      setSelected((ids) => ids.filter((id) => nextProjects.some((project) => project.id === id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  async function action(fn: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    if (!busy()) {
      setOpen(false);
      setPair(null);
      trigger?.focus();
    }
  };
  function keys(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key !== "Tab" || !panel) return;
    const elements = [
      ...panel.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),a[href]"),
    ];
    const first = elements[0],
      last = elements.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  const timer = setInterval(() => {
    if (open()) void refresh();
  }, 5000);
  onCleanup(() => clearInterval(timer));
  return (
    <>
      <button
        ref={trigger}
        class="mobile-access-entry no-drag"
        type="button"
        onClick={() => {
          setOpen(true);
          void refresh();
          queueMicrotask(() => panel?.querySelector<HTMLButtonElement>("button")?.focus());
        }}
      >
        {t("Connect phone")}
      </button>
      <Show when={open()}>
        <Portal>
          <div
            class="mobile-backdrop"
            role="presentation"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <section
              ref={panel}
              class="mobile-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-title"
              onKeyDown={keys}
            >
              <header>
                <h2 id="mobile-title">{t("Your Alpha Studio on your phone")}</h2>
                <button type="button" onClick={close} disabled={busy()} aria-label={t("Close")}>
                  ×
                </button>
              </header>
              <p>
                {t(
                  "Read projects and send messages through the Android app. Pair by scanning the QR below. Keep your PC on, online and running Alpha Studio.",
                )}
              </p>
              <Show when={error()}>
                <p role="alert" class="activity-error">
                  {error()}
                </p>
              </Show>
              <details>
                <summary>{t("Advanced: private VPN connection")}</summary>
                <ol>
                  <li>
                    {t(
                      "Install Tailscale on the PC and phone, and sign in to the same private network.",
                    )}
                  </li>
                  <li>
                    {t(
                      "On the PC, enable HTTPS sharing of this local service using Tailscale Serve:",
                    )}
                    <code>tailscale serve --bg --https=443 http://127.0.0.1:32145</code>
                  </li>
                  <li>
                    {t(
                      "Enter the HTTPS address Tailscale gives you below. Use private Serve, not public Funnel.",
                    )}
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() =>
                    void window.openbot.openUrl(
                      "https://tailscale.com/docs/reference/tailscale-cli/serve",
                    )
                  }
                >
                  {t("Open official connection guide")}
                </button>
              </details>
              <Show when={!status().running}>
                <p>
                  {t(
                    "Connect outside home through a temporary Cloudflare HTTPS relay. Your phone does not need a VPN. Traffic passes through Cloudflare; this preview connection lasts while the PC app and relay are running.",
                  )}
                </p>
                <button
                  type="button"
                  disabled={busy()}
                  onClick={() =>
                    void action(async () => {
                      setStatus(await window.openbot.agent.mobileStart({ mode: "relay" }));
                    })
                  }
                >
                  {t("Connect Android app by QR code")}
                </button>
              </Show>
              <label>
                {t("Private HTTPS address")}
                <input
                  type="url"
                  placeholder="https://meu-pc.tail123.ts.net"
                  value={origin() || status().origin || ""}
                  disabled={status().running || busy()}
                  onInput={(event) => setOrigin(event.currentTarget.value)}
                />
              </label>
              <Show
                when={!status().running}
                fallback={
                  <>
                    <p role="status">
                      {t(
                        "Local service active. External access requires the private HTTPS connection above.",
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() =>
                        void action(async () => {
                          setStatus(await window.openbot.agent.mobileStop());
                          setPair(null);
                        })
                      }
                    >
                      {t("Stop access and revoke all devices")}
                    </button>
                  </>
                }
              >
                <button
                  type="button"
                  disabled={busy() || !origin().trim()}
                  onClick={() =>
                    void action(async () =>
                      setStatus(
                        await window.openbot.agent.mobileStart({
                          mode: "private",
                          origin: origin(),
                        }),
                      ),
                    )
                  }
                >
                  {t("Start local mobile service")}
                </button>
              </Show>
              <Show when={status().running}>
                <details>
                  <summary>{t("1. Install the Android APK")}</summary>
                  <p>
                    {t(
                      "Scan this installation QR with your phone camera and install the APK. Then open Alpha Studio on Android and choose Read QR to scan the pairing QR below.",
                    )}
                  </p>
                  <img
                    class="mobile-pair-qr"
                    src={pairingQrDataUrl((status().origin ?? "") + "/app.apk")}
                    alt={t("Android APK download QR")}
                    width="280"
                    height="280"
                  />
                  <code>{status().origin}/app.apk</code>
                </details>
                <h3>{t("Pair a phone")}</h3>
                <p>{t("Choose exactly which projects this device can access.")}</p>
                <For each={projects()}>
                  {(project) => (
                    <label class="mobile-project">
                      <input
                        type="checkbox"
                        checked={selected().includes(project.id)}
                        onChange={(event) =>
                          setSelected((ids) =>
                            event.currentTarget.checked
                              ? [...ids, project.id]
                              : ids.filter((id) => id !== project.id),
                          )
                        }
                      />
                      {project.name}
                    </label>
                  )}
                </For>
                <label class="mobile-project">
                  <input
                    type="checkbox"
                    checked={canSend()}
                    onChange={(event) => setCanSend(event.currentTarget.checked)}
                  />
                  {t("Allow sending messages (can start model turns)")}
                </label>
                <button
                  type="button"
                  disabled={busy() || !selected().length}
                  onClick={() =>
                    void action(async () =>
                      setPair(
                        await window.openbot.agent.mobilePair({
                          projectIds: selected(),
                          canSend: canSend(),
                        }),
                      ),
                    )
                  }
                >
                  {t("Create pairing link")}
                </button>
                <Show when={pair()}>
                  {(link) => (
                    <section class="mobile-pair">
                      <p>
                        {t(
                          "Open this one-use link on your phone. It expires in five minutes; treat it as a password.",
                        )}
                      </p>
                      <img
                        class="mobile-pair-qr"
                        src={pairingQrDataUrl(link().url)}
                        alt={t("Scan this QR code in the Alpha Studio Android app")}
                        width="280"
                        height="280"
                      />
                      <textarea readonly aria-label={t("Pairing link")} value={link().url} />
                      <button
                        type="button"
                        onClick={() => void action(() => navigator.clipboard.writeText(link().url))}
                      >
                        {t("Copy pairing link")}
                      </button>
                      <time>{new Date(link().expiresAt).toLocaleTimeString()}</time>
                    </section>
                  )}
                </Show>
                <h3>{t("Paired devices")}</h3>
                <p>
                  {t(
                    "Sessions expire after 12 hours or when access stops. Restarting the app requires pairing again.",
                  )}
                </p>
                <For each={status().devices} fallback={<p>{t("No paired devices")}</p>}>
                  {(device) => (
                    <article class="mobile-device">
                      <strong>{device.name}</strong>
                      <p>
                        {device.canSend ? t("Read and send") : t("Read only")} ·{" "}
                        {device.projectIds.length} {t("projects")}
                      </p>
                      <button
                        type="button"
                        disabled={busy()}
                        onClick={() =>
                          void action(async () =>
                            setStatus(await window.openbot.agent.mobileRevoke(device.id)),
                          )
                        }
                      >
                        {t("Revoke device")}
                      </button>
                    </article>
                  )}
                </For>
              </Show>
            </section>
          </div>
        </Portal>
      </Show>
    </>
  );
}
