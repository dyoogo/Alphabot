import { z } from "zod";
import type { ProjectToolsCommand } from "../shared/project-tools";

const id = z.string().min(1).max(200),
  revision = z.number().int().positive();
const base = { projectId: id };
const named = { ...base, id: id.optional(), name: z.string().trim().min(1).max(100) };
const schema = z.discriminatedUnion("action", [
  z
    .object({
      ...base,
      action: z.literal("save_memory"),
      id: id.optional(),
      expectedRevision: revision.optional(),
      title: z.string().trim().min(1).max(100),
      content: z.string().trim().min(1).max(1500),
      verified: z.boolean().optional(),
      expiresAt: z.string().max(100).nullable().optional(),
    })
    .strict(),
  z
    .object({ ...base, action: z.literal("delete_memory"), id, expectedRevision: revision })
    .strict(),
  z
    .object({
      ...named,
      action: z.literal("save_connector"),
      url: z.string().min(1).max(500),
      token: z.string().max(4000).optional(),
      allowLocal: z.boolean(),
      botIds: z.array(id).max(50),
    })
    .strict(),
  z.object({ ...base, action: z.literal("inspect_connector"), id }).strict(),
  z
    .object({
      ...base,
      action: z.literal("grant_connector"),
      id,
      toolNames: z.array(id).max(100),
      catalogFingerprint: z.string().length(64),
    })
    .strict(),
  z.object({ ...base, action: z.literal("delete_connector"), id }).strict(),
  z
    .object({
      ...named,
      action: z.literal("save_job"),
      expectedRevision: revision.optional(),
      botId: id,
      kind: z.enum(["daily", "webhook", "github", "file"]),
      prompt: z.string().trim().min(1).max(2000),
      enabled: z.boolean(),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      timezone: z.string().min(1).max(100),
      weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
      file: z.string().max(500),
      maxRunsPerDay: z.number().int().min(1).max(24),
    })
    .strict(),
  z.object({ ...base, action: z.literal("delete_job"), id }).strict(),
  z.object({ ...base, action: z.literal("rotate_webhook"), id }).strict(),
  z.object({ ...base, action: z.literal("start_demo"), tabId: id }).strict(),
  z.object({ ...base, action: z.literal("stop_demo") }).strict(),
  z
    .object({
      ...base,
      action: z.literal("publish_demo"),
      id,
      name: z.string().trim().min(1).max(60),
      description: z.string().max(200),
      content: z.string().trim().min(1).max(20000),
      botIds: z.array(id).max(50),
    })
    .strict(),
  z.object({ ...base, action: z.literal("delete_demo"), id }).strict(),
]);
export function parseProjectToolsCommand(value: unknown): ProjectToolsCommand {
  return schema.parse(value);
}

const agentSchema = z
  .object({
    action: z.enum([
      "search_memory",
      "save_memory",
      "delete_memory",
      "list_connectors",
      "tool_schema",
      "call_tool",
    ]),
    query: z.string().trim().min(1).max(100).optional(),
    id: id.optional(),
    expectedRevision: revision.optional(),
    title: z.string().trim().min(1).max(100).optional(),
    content: z.string().trim().min(1).max(1500).optional(),
    connectorId: id.optional(),
    tool: id.optional(),
    args: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export const parseAgentProjectTools = (value: unknown) => agentSchema.parse(value);
