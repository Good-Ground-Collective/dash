import { z } from 'zod';
import type { JiraAgentAccessList } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
import type {
  JiraAgentAccessFlow,
  JiraAgentAccessReading,
} from '#lib/connections/agent-access/jira-agent-access-flow.ts';

/** What there is to show of the list. */
export type JiraAgentAccessShown =
  | { kind: 'listed'; list: JiraAgentAccessList }
  | { kind: 'absent' }
  | { kind: 'problem'; message: string };

export const jiraAgentAccessListingPropsSchema = z.object({
  flow: z.custom<JiraAgentAccessFlow>(),
});

export type JiraAgentAccessListingProps = z.input<
  typeof jiraAgentAccessListingPropsSchema
>;

/** The list a page shows, kept so that a slow older answer never replaces a newer one. */
export class JiraAgentAccessListingSvelte {
  /** Null until the first answer. */
  shown = $state.raw<JiraAgentAccessShown | null>(null);

  private readonly flow: JiraAgentAccessFlow;
  private asked = 0;
  private newestShown = 0;
  private readsUnderWay = 0;

  constructor(props: JiraAgentAccessListingProps) {
    this.flow = jiraAgentAccessListingPropsSchema.parse(props).flow;
  }

  async read(): Promise<void> {
    this.asked += 1;
    const question = this.asked;
    this.readsUnderWay += 1;
    const answer = await this.flow.read();
    this.readsUnderWay -= 1;

    if (question < this.newestShown) return;
    this.newestShown = question;
    this.showReading(answer);
  }

  /** A change's list is the newest word, so a read still under way is asked again. */
  async showChanged(list: JiraAgentAccessList): Promise<void> {
    this.asked += 1;
    this.newestShown = this.asked;
    this.shown = { kind: 'listed', list };
    if (this.readsUnderWay > 0) await this.read();
  }

  /** A failed read leaves a list already shown as it is. */
  private showReading(answer: JiraAgentAccessReading): void {
    if (answer.kind === 'listed' || answer.kind === 'absent') {
      this.shown = answer;
    } else if (this.shown?.kind !== 'listed') {
      this.shown = {
        kind: 'problem',
        message:
          answer.kind === 'signed-out'
            ? 'Your session ended.'
            : 'Mission Control didn’t send how agents reach Jira.',
      };
    }
  }
}
