import { z } from 'zod';

/** The part of an `agent.artifact` the relay looks at: the artifact and the version that name where its verdict and any refusal are left. */
export const deliveredArtifactSchema = z.looseObject({
  kind: z.literal('agent.artifact'),
  payload: z.looseObject({
    artifactId: z.uuid(),
    version: z.int().min(1).max(999),
  }),
});

/** The envelope kinds the relay tracks once Mission Control took them: the part of an `agent.question`, an agent's own `agent.answer` or an `agent.artifact` the relay looks at. */
export const deliveredEnvelopeSchema = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('agent.question'), id: z.uuid() }),
  z.looseObject({
    kind: z.literal('agent.answer'),
    payload: z.looseObject({ questionId: z.uuid() }),
  }),
  deliveredArtifactSchema,
]);

export type DeliveredEnvelope = z.output<typeof deliveredEnvelopeSchema>;
