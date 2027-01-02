import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

const textDeltaSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  text: z.string(),
});

const messageDeliveredSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seqs: z.array(z.int()),
});

const messageEditedSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seq: z.int(),
});

const transcriptUpdatedSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seq: z.int(),
});

const sessionOptionsUpdatedSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
});

/** The chat events on Mission Control's `/events`, sent to every member of the chat's workspace. */
export class TaskChatLiveEvents {
  /** Text the agent has written since the last one. It is never stored, so a page that opens late reads the finished text from the transcript. */
  static readonly TEXT_DELTA: LiveEventDefinition<
    z.infer<typeof textDeltaSchema>
  > = { name: 'task.text-delta', schema: textDeltaSchema };

  /** Lines were added to the transcript. It carries the newest line's number, never the text. */
  static readonly TRANSCRIPT_UPDATED: LiveEventDefinition<
    z.infer<typeof transcriptUpdatedSchema>
  > = { name: 'task.transcript-updated', schema: transcriptUpdatedSchema };

  /**
   * The agent's session took these owner lines in, so they no longer wait.
   */
  static readonly MESSAGE_DELIVERED: LiveEventDefinition<
    z.infer<typeof messageDeliveredSchema>
  > = { name: 'task.message-delivered', schema: messageDeliveredSchema };

  /**
   * A waiting message was changed. It carries the line's number, never the text.
   */
  static readonly MESSAGE_EDITED: LiveEventDefinition<
    z.infer<typeof messageEditedSchema>
  > = { name: 'task.message-edited', schema: messageEditedSchema };

  /** The models and commands the chat offers may have changed. It carries ids only. */
  static readonly SESSION_OPTIONS_UPDATED: LiveEventDefinition<
    z.infer<typeof sessionOptionsUpdatedSchema>
  > = {
    name: 'task.session-options-updated',
    schema: sessionOptionsUpdatedSchema,
  };

  /** `SESSION_OPTIONS_UPDATED` for one chat. `taskId` is asked when an event arrives. */
  static sessionOptionsUpdatedFor(
    taskId: () => string | null,
  ): LiveEventDefinition<z.infer<typeof sessionOptionsUpdatedSchema>> {
    return {
      name: TaskChatLiveEvents.SESSION_OPTIONS_UPDATED.name,
      schema: sessionOptionsUpdatedSchema.refine(
        (updated) => updated.taskId === taskId(),
      ),
    };
  }
}
