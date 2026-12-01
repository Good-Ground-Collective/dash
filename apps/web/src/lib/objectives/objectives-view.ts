import { z } from 'zod';
import type {
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';
import type { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
import {
  type ObjectiveRow,
  ObjectiveRows,
} from '#lib/objectives/objective-rows.ts';
import {
  type OverlayActionSet,
  OverlayActions,
} from '#lib/objectives/overlay-actions.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';

/** GitHub's guide to creating a Project, which is how an initiative starts. */
export const createProjectHelpUrl =
  'https://docs.github.com/issues/planning-and-tracking-with-projects/creating-projects/creating-a-project';

type ObjectivesConnection = Objectives['connections'][number];

/** What home got from Mission Control: the objectives, or `failed` when it didn't answer. */
export type ObjectivesState =
  | {
      status: 'loaded';
      objectives: Objectives;
      /** Whether any GitHub connection exists, which `/objectives` can't say before a connection's first read. */
      githubConnected: boolean;
      /** Whether any initiative exists in any status, so an empty filtered list can say they're hidden. */
      anyInitiative: boolean;
    }
  | { status: 'failed' };

/** `filtered-out` when initiatives exist but none match the filter. */
export type ObjectivesStatus =
  | 'failed'
  | 'not-connected'
  | 'first-sync'
  | 'empty'
  | 'filtered-out'
  | 'ready';

export interface ObjectiveEntry {
  row: ObjectiveRow;
  actions: OverlayActionSet;
}

export interface InitiativeEntry extends ObjectiveEntry {
  /** An epic listed as an initiative because it sits in no initiative. */
  standalone: boolean;
  epics: ObjectiveEntry[];
}

export interface ConnectionNotice {
  id: string;
  login: string;
  message: string;
}

export const objectivesViewPropsSchema = z.object({
  state: z.custom<ObjectivesState>(),
  facets: z
    .custom<ObjectiveFacets>()
    .optional()
    .describe('The page’s own facets. Home passes none.'),
});

export type ObjectivesViewProps = z.input<typeof objectivesViewPropsSchema>;

/** Home's objectives panel: which state it's in, its initiatives with their epics, and what each connection's last read said. */
export class ObjectivesView {
  private readonly state: ObjectivesState;
  private readonly facets: ObjectiveFacets | undefined;

  constructor(props: ObjectivesViewProps) {
    const parsed = objectivesViewPropsSchema.parse(props);
    this.state = parsed.state;
    this.facets = parsed.facets;
  }

  /** Every tracker the feed came from, whatever the facets hide. */
  get providers(): string[] {
    if (this.state.status === 'failed') return [];
    const { connections, initiatives } = this.state.objectives;
    return [
      ...new Set([
        ...connections.map(({ provider }) => provider),
        ...initiatives.map(({ provider }) => provider),
      ]),
    ];
  }

  /** The facets in use, named for the filtered-out notice. Empty unless they are what emptied a non-empty list. */
  get activeFilters(): string[] {
    if (this.state.status !== 'loaded' || this.facets === undefined) return [];
    const { initiatives } = this.state.objectives;
    if (initiatives.length === 0 || this.matching(initiatives).length > 0) {
      return [];
    }
    return this.facets.activeLabels;
  }

  get status(): ObjectivesStatus {
    if (this.state.status === 'failed') return 'failed';
    const { objectives, githubConnected, anyInitiative } = this.state;
    if (objectives.initiatives.length > 0) {
      return this.matching(objectives.initiatives).length > 0
        ? 'ready'
        : 'filtered-out';
    }

    const { connections } = objectives;
    if (connections.length === 0) {
      return githubConnected ? 'first-sync' : 'not-connected';
    }
    const reading = connections.every(
      ({ lastSyncedAt, lastError }) =>
        lastSyncedAt === null && lastError === null,
    );
    if (reading) return 'first-sync';
    return anyInitiative ? 'filtered-out' : 'empty';
  }

  get initiatives(): InitiativeEntry[] {
    if (this.state.status === 'failed') return [];
    return this.matching(this.state.objectives.initiatives).map((initiative) =>
      ObjectivesView.entry(initiative),
    );
  }

  get notices(): ConnectionNotice[] {
    if (this.state.status === 'failed') return [];
    return this.state.objectives.connections.flatMap((connection) => {
      const message = ObjectivesView.noticeFor(connection);
      return message === null
        ? []
        : [
            {
              id: connection.id,
              login: ObjectiveSources.connectionName(connection),
              message,
            },
          ];
    });
  }

  private matching(initiatives: InitiativeObjective[]): InitiativeObjective[] {
    return this.facets === undefined
      ? initiatives
      : this.facets.apply(initiatives);
  }

  /** What a connection's last read said that needs attention: its error, the followed keys its tracker no longer shows, or that only the most recent items were read. */
  static noticeFor(
    connection: Pick<
      ObjectivesConnection,
      'provider' | 'lastError' | 'truncated' | 'droppedKeys'
    >,
  ): string | null {
    if (connection.lastError !== null) return connection.lastError;
    if (connection.droppedKeys.length > 0) {
      return `${ObjectiveSources.label(connection.provider)} no longer shows ${connection.droppedKeys.join(', ')}. ${connection.droppedKeys.length === 1 ? 'It was' : 'They were'} deleted or hidden from you; unfollow ${connection.droppedKeys.length === 1 ? 'it' : 'them'} in Track new.`;
    }
    return connection.truncated === true
      ? 'This account has more Projects or epics than Dash reads, so only the most recent show.'
      : null;
  }

  private static entry(initiative: InitiativeObjective): InitiativeEntry {
    return {
      row: ObjectiveRows.of(initiative),
      actions: OverlayActions.for(initiative),
      standalone: initiative.standalone,
      epics: initiative.epics.map((epic) => ({
        row: ObjectiveRows.of(epic),
        actions: OverlayActions.for(epic),
      })),
    };
  }
}
