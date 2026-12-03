import { z } from 'zod';
import type {
  OrphanResolution,
  OrphanResolved,
} from '#lib/api/objectives-contracts.ts';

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

/** What the orphan form action answers: the orphan and choice it was for, `message` when the choice didn't save, and the fields a move left behind because the target's tracker sets them. */
export const orphanResultSchema = z.object({
  orphan: z.object({
    id: z.string().nullable(),
    action: z.enum(['delete', 'keep', 'reparent']).nullable(),
    message: z.string().nullable(),
    droppedFields: z.array(z.enum(['priority', 'dueDate', 'manualProgress'])),
  }),
});

export type OrphanResult = z.infer<typeof orphanResultSchema>;

/** `page.form`: what the last form action answered, which isn't always the orphan form's. */
export type OrphanFormResult =
  z.input<typeof orphanResultSchema> | null | undefined;

export class OrphanActions {
  /** The result of a posted orphan form in `page.form`, or `null` when it holds none. */
  static result(form: OrphanFormResult): OrphanResult['orphan'] | null {
    const parsed = orphanResultSchema.safeParse(form);
    return parsed.success ? parsed.data.orphan : null;
  }

  /** What a successful move left behind, or `null` when it carried everything over. */
  static dropped(
    form: OrphanFormResult,
  ): OrphanResolved['droppedFields'] | null {
    const result = OrphanActions.result(form);
    return result?.action === 'reparent' &&
      result.message === null &&
      result.droppedFields.length > 0
      ? result.droppedFields
      : null;
  }

  /** Parses a posted orphan form, or `null` when it isn't one. */
  static parseForm(form: FormData): OrphanForm | null {
    const parsed = orphanFormSchema.safeParse(Object.fromEntries(form));
    return parsed.success ? parsed.data : null;
  }
}
