import { z } from 'zod';

/** The two envelope kinds that open or close a question: the part of an `agent.question` or an agent's own `agent.answer` the relay looks at. */
export const deliveredEnvelopeSchema = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('agent.question'), id: z.uuid() }),
  z.looseObject({
    kind: z.literal('agent.answer'),
    payload: z.looseObject({ questionId: z.uuid() }),
  }),
]);

export type DeliveredEnvelope = z.output<typeof deliveredEnvelopeSchema>;
