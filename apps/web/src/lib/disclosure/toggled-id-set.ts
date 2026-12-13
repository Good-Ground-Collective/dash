import { z } from 'zod';

export const toggledIdSetPropsSchema = z.object({
  ids: z.array(z.string()).default([]),
});

export type ToggledIdSetProps = z.input<typeof toggledIdSetPropsSchema>;

/** A set of ids that can be flipped one at a time. Flipping returns a new set and leaves the original alone. */
export class ToggledIdSet {
  private readonly members: ReadonlySet<string>;

  constructor(props: ToggledIdSetProps = {}) {
    this.members = new Set(toggledIdSetPropsSchema.parse(props).ids);
  }

  get ids(): string[] {
    return [...this.members];
  }

  has(id: string): boolean {
    return this.members.has(id);
  }

  toggled(id: string): ToggledIdSet {
    const next = new Set(this.members);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return new ToggledIdSet({ ids: [...next] });
  }
}
