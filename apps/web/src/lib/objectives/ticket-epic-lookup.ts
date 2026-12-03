import { z } from 'zod';
import type { GithubFeedIssueReference } from '#lib/api/github-feed-contracts.ts';
import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';

/** The objectives as read, or `failed` when they could not be. Either state of an objectives page fits. */
export type LookupObjectives =
  { status: 'loaded'; objectives: Objectives } | { status: 'failed' };

export const ticketEpicLookupPropsSchema = z.object({
  objectives: z.custom<LookupObjectives | null>(),
});

export type TicketEpicLookupProps = z.input<typeof ticketEpicLookupPropsSchema>;

/** An epic and the initiative it belongs to. */
export interface EpicPlacement {
  epic: EpicObjective;
  initiative: InitiativeObjective;
}

const issueUrlSchema = z
  .string()
  .regex(/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/iu)
  .transform((url) => {
    const [owner, repository, , number] = new URL(url).pathname
      .slice(1)
      .split('/');
    return `${owner}/${repository}#${number}`.toLowerCase();
  });

/** Which epic an issue is a task of, read from the epics of the objectives it is given. */
export class TicketEpicLookup {
  private readonly placements = new Map<string, EpicPlacement>();

  constructor(props: TicketEpicLookupProps) {
    const { objectives } = ticketEpicLookupPropsSchema.parse(props);
    if (objectives?.status !== 'loaded') return;

    for (const initiative of objectives.objectives.initiatives) {
      for (const epic of initiative.epics) {
        const placement = { epic, initiative };
        this.remember(epic.url, placement);
        for (const url of epic.tasks.urls) this.remember(url, placement);
      }
    }
  }

  /** The epic an issue belongs to, or `null` when it isn't a task of any epic in the objectives. */
  placementOf(issue: GithubFeedIssueReference): EpicPlacement | null {
    return this.placements.get(TicketEpicLookup.key(issue)) ?? null;
  }

  private remember(url: string, placement: EpicPlacement): void {
    const parsed = issueUrlSchema.safeParse(url);
    if (parsed.success && !this.placements.has(parsed.data)) {
      this.placements.set(parsed.data, placement);
    }
  }

  /** Whether a ticket address is a GitHub issue, which is the only kind an epic's tasks can be matched to. */
  static isGithubIssueUrl(url: string): boolean {
    return issueUrlSchema.safeParse(url).success;
  }

  /** Tells two references to one issue apart from references to two issues. */
  static key(issue: GithubFeedIssueReference): string {
    return `${issue.repository}#${String(issue.number)}`.toLowerCase();
  }
}
