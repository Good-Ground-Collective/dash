import { z } from 'zod';

export const collapsedInitiativesPropsSchema = z.object({
  collapsed: z.array(z.string()).default([]),
});

export type CollapsedInitiativesProps = z.input<
  typeof collapsedInitiativesPropsSchema
>;

/** Which initiatives a person folded away, by id. Everything starts expanded, so nothing disappears until they choose. */
export class CollapsedInitiatives {
  private readonly collapsed: ReadonlySet<string>;

  constructor(props: CollapsedInitiativesProps = {}) {
    this.collapsed = new Set(
      collapsedInitiativesPropsSchema.parse(props).collapsed,
    );
  }

  get ids(): string[] {
    return [...this.collapsed];
  }

  isCollapsed(id: string): boolean {
    return this.collapsed.has(id);
  }

  /** A new set with `id` flipped, leaving every other initiative as it was. */
  toggled(id: string): CollapsedInitiatives {
    const collapsed = new Set(this.collapsed);
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    return new CollapsedInitiatives({ collapsed: [...collapsed] });
  }
}
