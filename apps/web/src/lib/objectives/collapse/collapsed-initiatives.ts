import { z } from 'zod';
import { ToggledIdSet } from '#lib/disclosure/toggled-id-set.ts';

export const collapsedInitiativesPropsSchema = z.object({
  collapsed: z.array(z.string()).default([]),
});

export type CollapsedInitiativesProps = z.input<
  typeof collapsedInitiativesPropsSchema
>;

/** Which initiatives a person folded away, by id. Everything starts expanded, so nothing disappears until they choose. */
export class CollapsedInitiatives {
  private readonly set: ToggledIdSet;

  constructor(props: CollapsedInitiativesProps = {}) {
    this.set = new ToggledIdSet({
      ids: collapsedInitiativesPropsSchema.parse(props).collapsed,
    });
  }

  get ids(): string[] {
    return this.set.ids;
  }

  isCollapsed(id: string): boolean {
    return this.set.has(id);
  }

  /** A new set with `id` flipped, leaving every other initiative as it was. */
  toggled(id: string): CollapsedInitiatives {
    return new CollapsedInitiatives({ collapsed: this.set.toggled(id).ids });
  }
}
