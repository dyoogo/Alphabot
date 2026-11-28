import { createMemo, createResource, For, onCleanup, Show } from "solid-js";
import type { HiringActivity, QueueSnapshot } from "../../../shared/ipc";
import type { BotProfile } from "../data";
import { t } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";
import { ProjectProfile } from "./ProjectProfile";
import { ProjectRoutines } from "./ProjectRoutines";
import { ProjectTools } from "./ProjectTools";
import { ProjectWork } from "./ProjectWork";
import { ProjectWorktrees } from "./ProjectWorktrees";

export function ProjectActivity(props: {
  projectId: string;
  bots: BotProfile[];
  queues: Record<string, QueueSnapshot>;
  attentionBotIds: string[];
  workingBotIds: string[];
  onSelect: (botId: string) => void;
}) {
  const [hiring, { refetch }] = createResource(
    () => props.projectId,
    async (projectId): Promise<HiringActivity> => {
      try {
        return await window.openbot.agent.listHiringActivity(projectId);
      } catch {
        return { available: false, notices: [] };
      }
    },
  );
  const unsubscribe = window.openbot.agent.onEvent((event) => {
    if (event.type === "hiring-changed" && event.projectId === props.projectId) void refetch();
  });
  onCleanup(unsubscribe);
  const effortLabel = (effort: string) =>
    t(
      (
        { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high" } as Record<
          string,
          string
        >
      )[effort] ?? effort,
    );
  const working = (bot: BotProfile) =>
    props.workingBotIds.includes(bot.id) ||
    props.queues[bot.id]?.deliveries.some(
      (item) => item.status === "starting" || item.status === "running",
    );
  const needsInput = (bot: BotProfile) =>
    props.attentionBotIds.includes(bot.id) ||
    Boolean(
      props.queues[bot.id]?.paused &&
        props.queues[bot.id]?.deliveries.some((item) => item.status === "queued"),
    );
  const ready = createMemo(() => props.bots.every((bot) => Boolean(props.queues[bot.id])));
  const pending = createMemo(() =>
    props.bots.reduce(
      (total, bot) =>
        total +
        (props.queues[bot.id]?.deliveries.filter((item) => item.status === "queued").length ?? 0),
      0,
    ),
  );
  const deliveries = createMemo(() =>
    props.bots
      .flatMap((bot) =>
        (props.queues[bot.id]?.deliveries ?? []).map((delivery) => ({ bot, delivery })),
      )
      .sort((a, b) => b.delivery.createdAt.localeCompare(a.delivery.createdAt))
      .slice(0, 12),
  );
  const label = (status: string) =>
    t(
      (
        {
          queued: "Queued",
          starting: "Starting",
          running: "Working",
          completed: "Completed",
          failed: "Failed",
          interrupted: "Interrupted",
          cancelled: "Cancelled",
        } as Record<string, string>
      )[status] ?? status,
    );
  return (
    <div class="project-activity">
      <section class="project-summary" aria-label={t("Project summary")}>
        <div>
          <strong>{ready() ? props.bots.filter(working).length : "…"}</strong>
          <span>{t("Active agents")}</span>
        </div>
        <div>
          <strong>{ready() ? pending() : "…"}</strong>
          <span>{t("In queue")}</span>
        </div>
        <div>
          <strong>{ready() ? props.bots.filter(needsInput).length : "…"}</strong>
          <span>{t("Needs your input")}</span>
        </div>
      </section>
      <ProjectProfile projectId={props.projectId} />
      <ProjectWorktrees projectId={props.projectId} />
      <ProjectWork projectId={props.projectId} bots={props.bots} />
      <ProjectTools projectId={props.projectId} bots={props.bots} />
      <ProjectRoutines projectId={props.projectId} />
      <h4>{t("Your team now")}</h4>
      <For each={props.bots}>
        {(bot) => (
          <button class="activity-agent" type="button" onClick={() => props.onSelect(bot.id)}>
            <AgentAvatar bot={bot} />
            <span>
              <strong>{bot.name}</strong>
              <small>
                {needsInput(bot) ? t("Needs your input") : working(bot) ? t("Working") : t("Ready")}
              </small>
            </span>
          </button>
        )}
      </For>
      <h4>{t("Recent hires")}</h4>
      <p class="activity-hint">{t("Recorded by the app. No extra model call.")}</p>
      <Show
        when={!hiring.loading}
        fallback={<p class="activity-hint">{t("Loading hiring activity…")}</p>}
      >
        <Show
          when={hiring()?.available}
          fallback={<p class="activity-hint">{t("Hiring history unavailable")}</p>}
        >
          <Show
            when={hiring()?.notices.length}
            fallback={<p class="activity-hint">{t("No recorded hires yet")}</p>}
          >
            <For each={hiring()?.notices}>
              {(notice) => (
                <article class="activity-hire">
                  <p>
                    <strong>{notice.leaderName}</strong> {t("hired")}{" "}
                    <strong>{notice.agentName}</strong>
                  </p>
                  <time dateTime={notice.at}>{new Date(notice.at).toLocaleString()}</time>
                  <dl>
                    <dt>{t("Role")}</dt>
                    <dd>{notice.role || t("Not specified")}</dd>
                    <dt>{t("Reports to")}</dt>
                    <dd>{notice.bossName}</dd>
                    <dt>{t("Model")}</dt>
                    <dd title={notice.modelId}>{notice.modelName}</dd>
                    <dt>{t("Reasoning effort")}</dt>
                    <dd>{effortLabel(notice.reasoningEffort)}</dd>
                    <dt>{t("Skills")}</dt>
                    <dd>{notice.skills.join(", ") || t("No skills assigned")}</dd>
                  </dl>
                  <Show when={notice.reason}>
                    <p class="hiring-reason">
                      {t("Hiring reason")}: {notice.reason}
                    </p>
                  </Show>
                  <button
                    type="button"
                    disabled={!props.bots.some((bot) => bot.id === notice.agentId)}
                    onClick={() => props.onSelect(notice.agentId)}
                  >
                    {t("Open agent")}
                  </button>
                </article>
              )}
            </For>
          </Show>
        </Show>
      </Show>
      <h4>{t("Recent messages")}</h4>
      <p class="activity-hint">{t("Current delivery states. Times refer to message creation.")}</p>
      <Show
        when={deliveries().length}
        fallback={<p class="activity-hint">{t("No activity yet")}</p>}
      >
        <For each={deliveries()}>
          {({ bot, delivery }) => (
            <button
              type="button"
              class="activity-event"
              data-status={delivery.status}
              onClick={() => props.onSelect(bot.id)}
            >
              <span>
                <strong>{bot.name}</strong>
                <time title={delivery.createdAt}>
                  {new Date(delivery.createdAt).toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </span>
              <small>{label(delivery.status)}</small>
              <p>{delivery.text || t("Attachments only")}</p>
              <Show when={delivery.error}>
                <small class="activity-error">{delivery.error}</small>
              </Show>
            </button>
          )}
        </For>
      </Show>
    </div>
  );
}
