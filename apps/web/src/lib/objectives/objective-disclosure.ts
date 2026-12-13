import { z } from 'zod';
import { ToggledIdSet } from '#lib/disclosure/toggled-id-set.ts';

export const objectiveDisclosurePropsSchema = z.object({
  open: z.array(z.string()).default([]),
});

export type ObjectiveDisclosureProps = z.input<
  typeof objectiveDisclosurePropsSchema
>;

/** Which collapsible objective and Since yesterday items are expanded, by id. Everything starts collapsed, so a long plan or a busy day still reads at a glance. */
export class ObjectiveDisclosure {
  private readonly set: ToggledIdSet;

  constructor(props: ObjectiveDisclosureProps = {}) {
    this.set = new ToggledIdSet({
      ids: objectiveDisclosurePropsSchema.parse(props).open,
    });
  }

  get openIds(): string[] {
    return this.set.ids;
  }

  isOpen(id: string): boolean {
    return this.set.has(id);
  }

  /** A new disclosure with `id` flipped, leaving every other item as it was. */
  toggled(id: string): ObjectiveDisclosure {
    return new ObjectiveDisclosure({ open: this.set.toggled(id).ids });
  }
}
