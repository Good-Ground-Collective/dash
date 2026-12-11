import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import type {
  BucketedItem,
  MissionEpicRow,
  MissionEpicState,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWaveRows } from '#lib/objectives/mission/mission-wave-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
import { QualifiedIssueId } from '#lib/objectives/mission/qualified-issue-id.ts';

interface EpicGroup {
  id: string;
  key: string;
  url: string | null;
  title: string | null;
  href: string | null;
  members: BucketedItem[];
  done: number;
  finished: boolean;
  hasTickets: boolean;
}

/** The epics of an initiative mission as Epic order lists them: the initiative's own order, one Now, the first open one after it Next. */
export class MissionEpicOrder {
  static of(props: {
    initiative: InitiativeObjective;
    items: BucketedItem[];
    epicInFlight: string | null;
    repository: string | null;
  }): MissionEpicRow[] {
    const { epicInFlight } = props;
    const epics = MissionEpicOrder.groups(props);
    const nowIndex = epics.findIndex(
      (epic) =>
        epic.hasTickets &&
        epicInFlight !== null &&
        MissionEpicOrder.names(epic, epicInFlight),
    );
    const nextKey =
      nowIndex < 0
        ? undefined
        : epics
            .slice(nowIndex + 1)
            .find(({ hasTickets, finished }) => hasTickets && !finished)?.id;

    return epics.map((epic) => {
      const total = epic.members.length;
      const state: MissionEpicState =
        nowIndex >= 0 && epics[nowIndex]?.id === epic.id
          ? 'now'
          : epic.finished
            ? 'done'
            : epic.id === nextKey
              ? 'next'
              : 'later';
      return {
        id: epic.id,
        key: epic.key,
        reference: MissionWording.reference(epic.key, props.repository),
        title: epic.title,
        href: epic.href,
        state,
        label: MissionWording.epicStateLabel(state),
        tone: MissionWording.epicStateTone(state),
        done: epic.done,
        total,
        detail:
          total === 0
            ? 'No tickets in the mission'
            : `${String(epic.done)} of ${String(total)} done`,
        waves: state === 'now' ? MissionWaveRows.of(epic.members) : [],
      };
    });
  }

  /** The matching key of an epic URL: the issue number or the Jira key it ends in. */
  private static trailingKey(url: string): string {
    return (
      url
        .replace(/[?#].*$/u, '')
        .split('/')
        .findLast((part) => part !== '') ?? url
    );
  }

  /** Whether an epic id from the status names this epic: for an epic Dash lists, a bare id by the last segment of the epic's URL and an `owner/repo#n` id by the repository and number in it; for one it doesn't, the id itself. */
  private static names(
    epic: { key: string; url: string | null },
    epicId: string,
  ): boolean {
    if (epic.url === null) return epic.key === epicId;
    if (QualifiedIssueId.parse(epicId) !== null) {
      return QualifiedIssueId.matchesUrl(epicId, epic.url);
    }
    return epic.key === epicId;
  }

  /** The initiative's epics in its order, then any epic the status names that Dash doesn't list, each with its items. A bare epic id belongs to one epic only, so two epics numbered alike never claim the same tickets; a qualified id names its epic exactly. */
  private static groups(props: {
    initiative: InitiativeObjective;
    items: BucketedItem[];
    repository: string | null;
  }): EpicGroup[] {
    const { initiative, items, repository } = props;
    const claimants = MissionEpicOrder.claimants({ initiative, repository });
    const known = initiative.epics.map((epic) => ({
      id: epic.id,
      key: MissionEpicOrder.trailingKey(epic.url),
      url: epic.url,
      title: epic.title,
      href: `/objectives/${encodeURIComponent(epic.id)}`,
      claims: claimants.has(epic.id),
      closed: epic.status === 'done',
    }));
    const unknown = [
      ...new Set(
        items
          .map(({ item }) => item.ticket.epicId)
          .filter(
            (id) => !known.some((epic) => MissionEpicOrder.names(epic, id)),
          ),
      ),
    ]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((key) => ({
        id: `unlisted:${key}`,
        key,
        url: null,
        title: null,
        href: null,
        claims: true,
        closed: false,
      }));

    return [...known, ...unknown].map(({ claims, closed, ...epic }) => {
      const members = items.filter(
        ({ item }) =>
          MissionEpicOrder.names(epic, item.ticket.epicId) &&
          (claims || QualifiedIssueId.parse(item.ticket.epicId) !== null),
      );
      const done = members.filter(({ bucket }) => bucket === 'done').length;
      return {
        ...epic,
        members,
        done,
        hasTickets: members.length > 0,
        finished: members.length > 0 ? done === members.length : closed,
      };
    });
  }

  /** The ids of the epics that own their key: of epics sharing one, the one in the mission's repository, else the first. */
  private static claimants(props: {
    initiative: InitiativeObjective;
    repository: string | null;
  }): Set<string> {
    const owner = new Map<string, { id: string; inRepository: boolean }>();
    for (const epic of props.initiative.epics) {
      const key = MissionEpicOrder.trailingKey(epic.url);
      const inRepository =
        props.repository !== null &&
        epic.url.startsWith(`https://github.com/${props.repository}/`);
      const held = owner.get(key);
      if (held === undefined || (inRepository && !held.inRepository)) {
        owner.set(key, { id: epic.id, inRepository });
      }
    }
    return new Set([...owner.values()].map(({ id }) => id));
  }
}
