import { createMemo, createSignal, For, Show } from "solid-js";
import type { QueueDelivery, QueueSnapshot } from "../../../shared/ipc";
import type { BotProfile } from "../data";
import { t } from "../i18n";
import { QueueMessageEditor } from "./QueueMessageEditor";

interface ProjectQueueProps {
  projectId: string;
  embedded?: boolean;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bots: BotProfile[];
  allBots: BotProfile[];
  queues: Record<string, QueueSnapshot>;
  errors: Record<string, string>;
  onRefresh: (botId: string) => void;
  onSelectAgent: (botId: string) => void;
  onCancel: (botId: string, deliveryId: string) => void;
  onResume: (botId: string) => void;
}

/** Project-owned queue, aggregated from every member, including unvisited chats. */
export function ProjectQueue(props: ProjectQueueProps) {
  const [editing, setEditing] = createSignal<QueueDelivery | null>(null);
  const pending = createMemo(() =>
    props.bots.reduce(
      (count, bot) =>
        count +
        (props.queues[bot.id]?.deliveries.filter((item) => item.status === "queued").length ?? 0),
      0,
    ),
  );
  const working = createMemo(() =>
    props.bots.reduce(
      (count, bot) =>
        count +
        (props.queues[bot.id]?.deliveries.filter(
          (item) => item.status === "running" || item.status === "starting",
        ).length ?? 0),
      0,
    ),
  );
  const incomplete = createMemo(() =>
    props.bots.some((bot) => !props.queues[bot.id] || props.errors[bot.id]),
  );
  const visibleBots = createMemo(() =>
    props.bots.filter(
      (bot) =>
        !props.queues[bot.id] ||
        props.errors[bot.id] ||
        props.queues[bot.id]?.paused ||
        props.queues[bot.id]?.deliveries.some(
          (item) =>
            item.status === "queued" || item.status === "running" || item.status === "starting",
        ),
    ),
  );
  return (
    <>
      <details
        class="project-queue"
        classList={{ "project-queue-embedded": props.embedded }}
        open={props.embedded || props.open}
        onToggle={(event) => {
          if (event.currentTarget.isConnected) props.onOpenChange(event.currentTarget.open);
        }}
        aria-label={t("Queue of {name}", { name: props.name })}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: summary is the native disclosure for details; a button cannot replace it. */}
        <summary
          role="button"
          tabIndex={0}
          aria-expanded={props.open}
          onClick={(event) => {
            event.preventDefault();
            props.onOpenChange(!props.open);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              props.onOpenChange(!props.open);
            }
          }}
        >
          <span>{t("Queue")}</span>
          <span class="project-queue-count" title={t("Pending messages")}>
            {incomplete() ? "…" : pending()}
          </span>
          <Show when={working() > 0}>
            <small>{t("{count} working", { count: working() })}</small>
          </Show>
        </summary>
        <div class="project-queue-body">
          <Show
            when={visibleBots().length > 0}
            fallback={<p class="project-queue-empty">{t("No pending messages")}</p>}
          >
            <For each={visibleBots()}>
              {(bot) => (
                <section
                  class="project-queue-agent"
                  aria-label={t("Queue for {name}", { name: bot.name })}
                >
                  <header>
                    <button
                      type="button"
                      class="project-queue-agent-link"
                      onClick={() => props.onSelectAgent(bot.id)}
                    >
                      {bot.name}
                    </button>
                    <Show when={props.queues[bot.id]?.paused}>
                      <span>{t("Queue paused")}</span>
                      <button type="button" onClick={() => props.onResume(bot.id)}>
                        {t("Resume queue")}
                      </button>
                    </Show>
                  </header>
                  <Show when={props.errors[bot.id]}>
                    <p role="alert">
                      {props.errors[bot.id]}{" "}
                      <button type="button" onClick={() => props.onRefresh(bot.id)}>
                        {t("Retry")}
                      </button>
                    </p>
                  </Show>
                  <Show when={!props.queues[bot.id] && !props.errors[bot.id]}>
                    <p>{t("Loading queue…")}</p>
                  </Show>
                  <For
                    each={
                      props.queues[bot.id]?.deliveries
                        .filter(
                          (item) =>
                            item.status === "queued" ||
                            item.status === "running" ||
                            item.status === "starting",
                        )
                        .sort(
                          (a, b) => Number(a.status === "queued") - Number(b.status === "queued"),
                        ) ?? []
                    }
                  >
                    {(delivery) => (
                      <div class="project-queue-entry" data-status={delivery.status}>
                        <details class="project-queue-message">
                          <summary>
                            <span class="project-queue-route">
                              <strong>
                                {delivery.status === "queued"
                                  ? `${t("Queued")} #${delivery.position ?? "–"}`
                                  : t("Working")}
                              </strong>
                              <span>
                                {delivery.sender.kind === "user"
                                  ? t("You")
                                  : delivery.sender.kind === "external"
                                    ? delivery.sender.clientName
                                    : (props.allBots.find(
                                        (member) =>
                                          member.id ===
                                          (delivery.sender.kind === "bot"
                                            ? delivery.sender.botId
                                            : ""),
                                      )?.name ?? t("Agent"))}
                              </span>
                              <span aria-hidden="true">→</span>
                              <span>{bot.name}</span>
                            </span>
                            <span class="project-queue-preview">
                              {delivery.text || t("Attachments only")}
                            </span>
                          </summary>
                          <p class="project-queue-full-text">
                            {delivery.text || t("Attachments only")}
                          </p>
                          <For each={delivery.attachments}>
                            {(attachment) => <small>{attachment.name}</small>}
                          </For>
                        </details>
                        <Show
                          when={delivery.status === "queued" && delivery.sender.kind === "user"}
                        >
                          <button
                            type="button"
                            class="project-queue-edit"
                            aria-label={t("Edit queued message {position} for {name}", {
                              position: delivery.position ?? "",
                              name: bot.name,
                            })}
                            onClick={() => setEditing(delivery)}
                          >
                            {t("Edit")}
                          </button>
                        </Show>
                        <Show when={delivery.status === "queued"}>
                          <button
                            type="button"
                            class="project-queue-remove"
                            aria-label={t("Cancel queued message {position} for {name}", {
                              position: delivery.position ?? "",
                              name: bot.name,
                            })}
                            onClick={() => props.onCancel(bot.id, delivery.id)}
                          >
                            ×
                          </button>
                        </Show>
                      </div>
                    )}
                  </For>
                </section>
              )}
            </For>
          </Show>
        </div>
      </details>
      <Show when={editing()} keyed>
        {(delivery) => (
          <QueueMessageEditor
            delivery={delivery}
            onClose={() => setEditing(null)}
            onSaved={() => props.onRefresh(delivery.recipientBotId)}
          />
        )}
      </Show>
    </>
  );
}
