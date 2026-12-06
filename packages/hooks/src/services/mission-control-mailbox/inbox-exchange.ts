import {
  agentAnswer,
  artifactComment,
  artifactStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const inboxEnvelopeSchema = z.discriminatedUnion('kind', [
  agentAnswer.schema,
  artifactStatus.schema,
  artifactComment.schema,
]);

/** What a forwarder writes into an agent's inbox: an answer, a verdict on an artifact version, or a comment on one. */
export type InboxEnvelope = z.output<typeof inboxEnvelopeSchema>;

/**
 * An inbox item Mission Control handed over: a valid item with the id to acknowledge it by, or what could
 * be told about one that is not. An answer is acknowledged by its question id, every other kind by its envelope id.
 */
export type PendingInboxItem =
  | {
      status: 'valid';
      ackId: string;
      sessionId: string;
      fileName: string;
      envelope: InboxEnvelope;
    }
  | { status: 'invalid'; ackId: string | undefined; issues: string[] };

const validItemSchema = z.looseObject({
  sessionId: z.string(),
  fileName: z.string(),
  envelope: inboxEnvelopeSchema,
});

const namedItemSchema = z.looseObject({
  envelope: z.union([
    z
      .looseObject({
        kind: z.literal('agent.answer'),
        payload: z.looseObject({ questionId: z.uuid() }),
      })
      .transform(({ payload }) => payload.questionId),
    z
      .looseObject({
        kind: z.string().refine((kind) => kind !== 'agent.answer'),
        id: z.uuid(),
      })
      .transform(({ id }) => id),
  ]),
});

const pendingInboxItemSchema = z
  .unknown()
  .transform((raw): PendingInboxItem => {
    const parsed = validItemSchema.safeParse(raw);
    if (parsed.success) {
      const { envelope, sessionId, fileName } = parsed.data;
      return {
        status: 'valid',
        ackId:
          envelope.kind === 'agent.answer'
            ? envelope.payload.questionId
            : envelope.id,
        sessionId,
        fileName,
        envelope,
      };
    }

    return {
      status: 'invalid',
      ackId: namedItemSchema.safeParse(raw).data?.envelope,
      issues: parsed.error.issues.map(
        ({ path, message }) => `${path.join('.') || '(root)'} ${message}`,
      ),
    };
  });

export const pendingInboxSchema = z.object({
  items: z.array(pendingInboxItemSchema),
});

export const inboxAcknowledgementSchema = z.object({
  delivered: z.array(z.string()),
  ignoredIds: z.array(z.string()),
});

/** Which acknowledged ids Mission Control marked delivered now, and which it had already marked or did not know. */
export type InboxAcknowledgement = z.output<typeof inboxAcknowledgementSchema>;
