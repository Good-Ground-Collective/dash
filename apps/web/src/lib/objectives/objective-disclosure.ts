import { z } from 'zod';

export const objectiveDisclosurePropsSchema = z.object({
  open: z.array(z.string()).default([]),
});

export type ObjectiveDisclosureProps = z.input<
  typeof objectiveDisclosurePropsSchema
>;

/** Which collapsible objective and Since yesterday items are expanded, by id. Everything starts collapsed, so a long plan or a busy day still reads at a glance. */
export class ObjectiveDisclosure {
  private readonly open: ReadonlySet<string>;

  constructor(props: ObjectiveDisclosureProps = {}) {
    this.open = new Set(objectiveDisclosurePropsSchema.parse(props).open);
  }

  get openIds(): string[] {
    return [...this.open];
  }

  isOpen(id: string): boolean {
    return this.open.has(id);
  }

  /** A new disclosure with `id` flipped, leaving every other item as it was. */
  toggled(id: string): ObjectiveDisclosure {
    const open = new Set(this.open);
    if (open.has(id)) open.delete(id);
    else open.add(id);
    return new ObjectiveDisclosure({ open: [...open] });
  }
}
