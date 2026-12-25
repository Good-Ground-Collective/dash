import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import type {
  BucketedItem,
  MissionEpicRow,
  MissionEpicState,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionEpicMatch } from '#lib/objectives/mission/mission-epic-match.ts';
import { MissionEpicReference } from '#lib/objectives/mission/mission-epic-reference.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
import { MissionWaveWording } from '#lib/objectives/mission/waves/mission-wave-wording.ts';
import { MissionWaveRows } from '#lib/objectives/mission/waves/mission-wave-rows.ts';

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
  claims: boolean;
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
        MissionEpicMatch.holds(epic, epicInFlight),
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
      const waves =
        state === 'now'
          ? MissionWaveRows.of({
              items: epic.members,
              repository: props.repository,
            })
          : [];
      return {
        id: epic.id,
        key: epic.key,
        reference: MissionEpicReference.of(epic, props.repository),
        title: epic.title,
        href: epic.href,
        state,
        label:
          state === 'now'
            ? MissionWaveWording.currentEpic(waves)
            : MissionWording.epicStateLabel(state),
        tone: MissionWording.epicStateTone(state),
        done: epic.done,
        total,
        detail:
          total === 0
            ? 'No tickets in the mission'
            : `${String(epic.done)} of ${String(total)} done`,
        waves,
      };
    });
  }

  /** The items of one epic, matched as the initiative’s Epic order matches them. */
  static itemsOf(props: {
    initiative: InitiativeObjective | null;
    epic: { id: string; url: string };
    items: BucketedItem[];
    repository: string | null;
  }): BucketedItem[] {
    const { initiative, epic, repository } = props;
    const listed = initiative?.epics.some(({ id }) => id === epic.id) ?? false;
    const claims =
      initiative === null ||
      !listed ||
      MissionEpicOrder.claimants({ initiative, repository }).has(epic.id);
    const match = {
      key: MissionEpicMatch.trailingKey(epic.url),
      url: epic.url,
      claims,
    };
    return props.items.filter(({ item }) =>
      MissionEpicMatch.holds(match, item.ticket.epicId),
    );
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
      key: MissionEpicMatch.trailingKey(epic.url),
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
            (id) => !known.some((epic) => MissionEpicMatch.names(epic, id)),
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

    return [...known, ...unknown].map(({ closed, ...epic }) => {
      const members = items.filter(({ item }) =>
        MissionEpicMatch.holds(epic, item.ticket.epicId),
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
      const key = MissionEpicMatch.trailingKey(epic.url);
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
