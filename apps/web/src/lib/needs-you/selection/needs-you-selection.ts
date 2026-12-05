import { z } from 'zod';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';

export const needsYouSelectionPropsSchema = z.object({
  items: z
    .custom<readonly NeedsYouItem[]>((value) => Array.isArray(value))
    .describe('The open items Mission Control raised, agents included.'),
});

export type NeedsYouSelectionProps = z.input<
  typeof needsYouSelectionPropsSchema
>;

/**
 * What needs the person, decided once for the bubble, Home's card and the Agents page: an
 * agent asking a question, a workflow broken on its repository's default branch, and the
 * objectives and due Jira issues Mission Control raises. Review requests and failing checks
 * on the person's own pull requests stay on the GitHub page, and an agent that stopped
 * responding stays on the Agents page, where it can be dismissed.
 */
export class NeedsYouSelection {
  readonly items: readonly NeedsYouItem[];

  constructor(props: NeedsYouSelectionProps) {
    this.items = needsYouSelectionPropsSchema
      .parse(props)
      .items.filter((item) => item.kind !== 'stopped_responding');
  }

  /** Every question open to an answer, one card each, in the order the items are shown and newest first within an item. */
  get questions(): readonly OpenQuestion[] {
    return this.items.flatMap(NeedsYouItemKinds.openQuestions);
  }

  get count(): number {
    return this.items.length;
  }
}
