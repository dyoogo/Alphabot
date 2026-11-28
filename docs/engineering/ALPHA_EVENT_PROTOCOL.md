# Alpha Smart Queue — first slice

Status: **VERIFIED_OFFLINE** (2026-11-28). Not packaged or installed. No real model turn has used it.

## Problem found in the code

When an agent finished a task another agent had sent it, its final answer was automatically sent back to the sender as a new message (`#relayAgentResult`), and **every** such message started a new model turn for the sender. A chief that sent one task to N teammates paid N extra full turns just to read N reports, often before all of them were ready.

## What changed

1. **Reply batching** (`agent-service.ts` `#relayAgentResult` / `#wakeWithReplies`, `mailbox-store.ts` `replyBatch`):
   - While other recipients of the same original message still have pending deliveries (queued, starting or running), a teammate's result is recorded for the sender as a **notification**: visible in the chat, delivery already `completed`, **no turn started**. It is audited as `queue.batched`.
   - When the last pending delivery ends, the sender is woken **once**, by one message that aggregates every recorded result, the final one, and each teammate whose delivery ended `failed`, `interrupted` or `cancelled` ("No result: …"). **No finding is dropped.** The text is bounded at 100 000 characters, with a pointer to the chat if it is truncated.
   - The last delivery can end by completion, failure, interruption or a user cancellation; all four paths trigger the single wake. Idempotency key `auto-batch:<messageId>` prevents double wakes.
   - A single-recipient message behaves as before: one result, one wake.
   - Explicit replies an agent sends with `send_message` are not batched.
2. **Fanout limit:** new `limits.maxFanout` in `security-policy.json` (default 6, range 1–32). An agent message to more teammates is refused before anything is queued and audited as `budget.blocked`.

Existing mechanisms kept: idempotency keys, hourly agent-message rate limit, `maxChainDepth`, turn budgets, pausing, and FIFO order.

## Evidence

- `mailbox-store.test.ts`: notify-only deliveries never queue; `replyBatch` pending/notified/unfinished across completed, cancelled and failed recipients; the notification survives a restart.
- `agent-service.test.ts`, with real fake-provider turns:
  - two teammates reply → the chief has **0** turns after the first reply and exactly **1** turn after the second, whose input contains both results, with no loop back;
  - the second delivery is cancelled → one wake with "1 of 2 replied" and the cancellation noted;
  - 7 recipients → refused with "Fanout limit reached", and no delivery created.
- **Mutation check:** with batching disabled, the batching test fails.

## Not done

- The structured `AlphaEvent` envelope (correlation/causation IDs, sequence, schema version) and the four event classes as a general bus.
- Dead-letter view and manual requeue for failed deliveries.
- Batching explicit `send_message` replies.
- Priorities and backpressure beyond the existing limits.
- The UI shows batched notifications as normal incoming messages, with no distinct "no turn" badge.
- Real token savings are **not measured**; they need authorized real turns. The tested fact is the count of turns started.
