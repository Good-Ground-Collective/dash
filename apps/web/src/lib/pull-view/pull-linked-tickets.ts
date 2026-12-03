import { z } from 'zod';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { TicketEpicLookup } from '#lib/home/ticket-epic-lookup.ts';
import { ObjectiveRows } from '#lib/objectives/objective-rows.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import type {
  ClosingIssue,
  FoundPull,
  LinkedObjective,
  LinkedTicket,
  PullLiveState,
} from '#lib/pull-view/pull-view-types.ts';

const linkedTicketsPropsSchema = z.object({
  found: z.custom<FoundPull>(),
  live: z.custom<PullLiveState>(),
  objectives: z
    .custom<ObjectivesState | null>()
    .describe(
      'Null when the objectives were not read, which shows the issues without placements.',
    ),
});

/** The issues a pull request closes, each with the epic and initiative that own it when Dash knows them. */
export class PullLinkedTickets {
  private readonly issues: ClosingIssue[];
  private readonly lookup: TicketEpicLookup;

  constructor(props: z.input<typeof linkedTicketsPropsSchema>) {
    const valid = linkedTicketsPropsSchema.parse(props);
    this.issues = PullLinkedTickets.issuesOf(valid);
    this.lookup = new TicketEpicLookup({ objectives: valid.objectives });
  }

  list(): LinkedTicket[] {
    return this.issues.map((issue) => {
      const placement = this.lookup.placementOf(issue);
      return {
        key: TicketEpicLookup.key(issue),
        reference: `${issue.repository} #${String(issue.number)}`,
        title: issue.title,
        url: issue.url,
        epic:
          placement === null ? null : PullLinkedTickets.linked(placement.epic),
        initiative:
          placement === null
            ? null
            : PullLinkedTickets.linked(placement.initiative),
      };
    });
  }

  /** The live read names each issue's title and address. When it failed, the stored feed gives only the repository and number, which is enough to link the issue. */
  static issuesOf(props: {
    found: FoundPull;
    live: PullLiveState;
  }): ClosingIssue[] {
    if (props.live.status === 'loaded') return props.live.details.closingIssues;
    return props.found.pull.closingIssues.map((issue) => ({
      ...issue,
      title: null,
      url: `https://github.com/${issue.repository}/issues/${String(issue.number)}`,
    }));
  }

  private static linked(
    objective: EpicObjective | InitiativeObjective,
  ): LinkedObjective {
    const row = ObjectiveRows.of(objective);
    return { title: row.title, href: row.href, progress: row.progress };
  }
}
