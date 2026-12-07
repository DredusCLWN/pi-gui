import type { SessionMessageInput, SessionQueuedMessage } from "@pi-gui/session-driver/types";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { messageText } from "./session-supervisor-utils.js";

/** The queue fields a managed session record must expose to these helpers. */
export interface QueuedMessageOwner {
  queuedMessages: SessionQueuedMessage[];
  startingQueuedMessage: SessionQueuedMessage | undefined;
  startedQueuedMessageIds: Set<string>;
  updatedAt: string;
}

export function cloneQueuedMessage(message: SessionQueuedMessage): SessionQueuedMessage {
  return {
    ...message,
    ...(message.attachments
      ? {
          attachments: message.attachments.map(
            (attachment: NonNullable<SessionQueuedMessage["attachments"]>[number]) => ({
              ...attachment,
            }),
          ),
        }
      : {}),
  };
}

export function queuedMessageFromInput(
  input: SessionMessageInput,
  timestamp: string,
): SessionQueuedMessage {
  return {
    id: randomUUID(),
    mode: input.deliverAs!,
    text: input.text,
    ...(input.attachments
      ? {
          attachments: input.attachments.map((attachment) => ({ ...attachment })),
        }
      : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * A message pi delivered stays listed when its text did not match the started one (pi expanded
 * a template, say). pi queues each kind in list order and takes from the front, so what it still
 * holds is the last of each kind, as many as it counts; the rest count as started. Call it only
 * when pi's queue was built from the list (no rebuild in flight).
 */
export function forgetDeliveredQueuedMessages(
  record: QueuedMessageOwner,
  session: AgentSession,
): SessionQueuedMessage[] {
  const steers = record.queuedMessages.filter((message) => message.mode === "steer");
  const followUps = record.queuedMessages.filter((message) => message.mode === "followUp");
  const held = new Set([
    ...steers.slice(Math.max(0, steers.length - session.getSteeringMessages().length)),
    ...followUps.slice(Math.max(0, followUps.length - session.getFollowUpMessages().length)),
  ]);
  for (const message of record.queuedMessages) {
    if (!held.has(message)) record.startedQueuedMessageIds.add(message.id);
  }
  record.queuedMessages = record.queuedMessages.filter((message) => held.has(message));
  return record.queuedMessages;
}

/** pi's first user message after a queued message started a turn is that message. */
export function takeStartingQueuedMessage(
  record: QueuedMessageOwner,
  timestamp: string,
): SessionQueuedMessage | undefined {
  const started = record.startingQueuedMessage;
  if (!started) return undefined;
  record.startingQueuedMessage = undefined;
  record.updatedAt = timestamp;
  return started;
}

export function reconcileQueuedMessagesForStartedUserMessage(
  record: QueuedMessageOwner,
  message: unknown,
  timestamp: string,
): SessionQueuedMessage | undefined {
  if (typeof message !== "object" || message === null) {
    return undefined;
  }

  const text = messageText(message as Record<string, unknown>);
  if (!text) {
    return undefined;
  }

  const steeringIndex = record.queuedMessages.findIndex(
    (item) => item.mode === "steer" && item.text === text,
  );
  if (steeringIndex !== -1) {
    const [started] = record.queuedMessages.splice(steeringIndex, 1);
    record.updatedAt = timestamp;
    return started;
  }

  const followUpIndex = record.queuedMessages.findIndex(
    (item) => item.mode === "followUp" && item.text === text,
  );
  if (followUpIndex !== -1) {
    const [started] = record.queuedMessages.splice(followUpIndex, 1);
    record.updatedAt = timestamp;
    return started;
  }

  return undefined;
}
