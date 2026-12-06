import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import type {
  BucketedItem,
  MissionEpicRow,
  MissionEpicState,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWaveRows } from '#lib/objectives/mission/mission-wave-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

interface EpicGroup {
  key: string;
  title: string | null;
  href: string | null;
  members: BucketedItem[];
  done: number;
  finished: boolean;
}

/** The epics of an initiative mission as Epic order lists them: the initiative's own order, one Now, the first open one after it Next. */
export class MissionEpicOrder {
  static of(props: {
    initiative: InitiativeObjective;
    items: BucketedItem[];
    epicInFlight: string | null;
  }): MissionEpicRow[] {
    const { epicInFlight } = props;
    const epics = MissionEpicOrder.groups(props);
    const nowIndex = epics.findIndex(({ key }) => key === epicInFlight);
    const nextKey =
      nowIndex < 0
        ? undefined
        : epics.slice(nowIndex + 1).find(({ finished }) => !finished)?.key;

    return epics.map((epic) => {
      const total = epic.members.length;
      const state: MissionEpicState =
        epic.key === epicInFlight
          ? 'now'
          : epic.finished
            ? 'done'
            : epic.key === nextKey
              ? 'next'
              : 'later';
      return {
        key: epic.key,
        reference: MissionWording.reference(epic.key),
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

  /** The initiative's epics in its order, then any epic the status names that Dash doesn't list, each with its items. */
  private static groups(props: {
    initiative: InitiativeObjective;
    items: BucketedItem[];
  }): EpicGroup[] {
    const { initiative, items } = props;
    const known = initiative.epics.map((epic) => ({
      key: MissionEpicOrder.trailingKey(epic.url),
      title: epic.title,
      href: `/objectives/${encodeURIComponent(epic.id)}`,
    }));
    const knownKeys = new Set(known.map(({ key }) => key));
    const unknown = [
      ...new Set(
        items
          .map(({ item }) => item.ticket.epicId)
          .filter((id) => !knownKeys.has(id)),
      ),
    ]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((key) => ({ key, title: null, href: null }));

    return [...known, ...unknown].map((epic) => {
      const members = items.filter(
        ({ item }) => item.ticket.epicId === epic.key,
      );
      const done = members.filter(({ bucket }) => bucket === 'done').length;
      return {
        ...epic,
        members,
        done,
        finished: members.length > 0 && done === members.length,
      };
    });
  }
}
