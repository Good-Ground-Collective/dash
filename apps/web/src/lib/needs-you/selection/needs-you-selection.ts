import { z } from 'zod';
import type {
  ArtifactToLookAtNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';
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
 * responding stays on the Agents page, where it can be dismissed. The artifacts agents made
 * for the person are kept apart as `toLookAt`: they are listed after everything else but
 * are not part of `count`, which means something is waiting on the person.
 */
export class NeedsYouSelection {
  readonly items: readonly NeedsYouItem[];
  readonly toLookAt: readonly ArtifactToLookAtNeedsYouItem[];

  constructor(props: NeedsYouSelectionProps) {
    const shown = needsYouSelectionPropsSchema
      .parse(props)
      .items.filter((item) => item.kind !== 'stopped_responding');
    this.items = shown.filter(
      (item) => !NeedsYouItemKinds.artifactToLookAt(item),
    );
    this.toLookAt = shown.filter(NeedsYouItemKinds.artifactToLookAt);
  }

  /** Every question open to an answer, one card each, in the order the items are shown and newest first within an item. */
  get questions(): readonly OpenQuestion[] {
    return this.items.flatMap(NeedsYouItemKinds.openQuestions);
  }

  /** What is waiting on the person. Artifacts to look at are not in it. */
  get count(): number {
    return this.items.length;
  }
}
