import { z } from 'zod';
import type { OrphanResolution } from '#lib/api/objectives-contracts.ts';

/** One choice for one orphaned objective, as Mission Control takes it. */
export interface OrphanForm {
  nodeId: string;
  resolution: OrphanResolution;
}

/** The orphan form as the browser posts it: `nodeId`, `action`, and `targetNodeId` for a move. */
export const orphanFormSchema = z
  .object({ nodeId: z.string().min(1) })
  .and(
    z.discriminatedUnion('action', [
      z.object({ action: z.literal('delete') }),
      z.object({ action: z.literal('keep') }),
      z.object({
        action: z.literal('reparent'),
        targetNodeId: z.string().min(1),
      }),
    ]),
  )
  .transform((form): OrphanForm => ({
    nodeId: form.nodeId,
    resolution:
      form.action === 'reparent'
        ? { action: 'reparent', targetNodeId: form.targetNodeId }
        : { action: form.action },
  }));

/** What the orphan form action answers: the orphan it was for, and `message` when the choice didn't save. */
export const orphanResultSchema = z.object({
  orphan: z.object({
    id: z.string().nullable(),
    message: z.string().nullable(),
  }),
});

export type OrphanResult = z.infer<typeof orphanResultSchema>;

export class OrphanActions {
  /** Parses a posted orphan form, or `null` when it isn't one. */
  static parseForm(form: FormData): OrphanForm | null {
    const parsed = orphanFormSchema.safeParse(Object.fromEntries(form));
    return parsed.success ? parsed.data : null;
  }
}
