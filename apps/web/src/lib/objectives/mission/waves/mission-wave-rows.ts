import type {
  BucketedItem,
  MissionTicketState,
  MissionWave,
  MissionWaveTicket,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
import { MissionWaveWording } from '#lib/objectives/mission/waves/mission-wave-wording.ts';

interface WaveGroup {
  number: number;
  members: BucketedItem[];
}

interface WaveGrouping {
  /** Finished items that no wave holds. */
  finished: BucketedItem[];
  groups: WaveGroup[];
}

/**
 * The waves of a mission's items, each with its tickets: which are done, which is Now, and the
 * rest Blocked. A report with planned waves places every ticket in the wave it was planned in,
 * numbered from 1 within these items. Without them, `wave` counts only what is still open, so the
 * finished tickets make one Done group ahead of the open waves. With `renumber`, the open waves
 * count from 1 too, for items cut out of a larger plan.
 */
export class MissionWaveRows {
  static of(props: {
    items: BucketedItem[];
    repository: string | null;
    renumber?: boolean;
  }): MissionWave[] {
    const { items, repository } = props;
    const planned = items.some(({ item }) => item.plannedWave !== undefined);
    const { finished, groups } = planned
      ? MissionWaveRows.byPlannedWave(items)
      : MissionWaveRows.byOpenWave({
          items,
          renumber: props.renumber ?? false,
        });

    const current = groups.find(({ members }) =>
      members.some(({ bucket }) => bucket !== 'done'),
    );
    const waves = groups.map((group) =>
      MissionWaveRows.wave({
        group,
        current: group === current,
        repository,
      }),
    );
    return finished.length === 0
      ? waves
      : [MissionWaveRows.doneGroup({ finished, repository }), ...waves];
  }

  /** An open item the report gave no planned wave follows the last planned one. */
  private static byPlannedWave(items: BucketedItem[]): WaveGrouping {
    const unplanned = items.filter(
      ({ item }) => item.plannedWave === undefined,
    );
    const open = unplanned.filter(({ bucket }) => bucket !== 'done');

    const planned = MissionWaveRows.numbersOf(
      items.map(({ item }) => item.plannedWave),
    ).map((number) => items.filter(({ item }) => item.plannedWave === number));
    const members = open.length === 0 ? planned : [...planned, open];

    return {
      finished: unplanned.filter(({ bucket }) => bucket === 'done'),
      groups: members.map((group, index) => ({
        number: index + 1,
        members: group,
      })),
    };
  }

  private static byOpenWave(props: {
    items: BucketedItem[];
    renumber: boolean;
  }): WaveGrouping {
    const { items, renumber } = props;
    const open = items.filter(({ bucket }) => bucket !== 'done');
    return {
      finished: items.filter(({ bucket }) => bucket === 'done'),
      groups: MissionWaveRows.numbersOf(open.map(({ item }) => item.wave)).map(
        (number, index) => ({
          number: renumber ? index + 1 : number,
          members: open.filter(({ item }) => item.wave === number),
        }),
      ),
    };
  }

  private static numbersOf(waves: (number | undefined)[]): number[] {
    return [...new Set(waves.filter((wave) => wave !== undefined))].sort(
      (a, b) => a - b,
    );
  }

  private static wave(props: {
    group: WaveGroup;
    current: boolean;
    repository: string | null;
  }): MissionWave {
    const { number, members } = props.group;
    const done = members.filter(({ bucket }) => bucket === 'done').length;
    const standing =
      done === members.length ? 'done' : props.current ? 'now' : 'blocked';
    return {
      number,
      title: MissionWaveWording.title(number),
      standing,
      label: MissionWaveWording.pill({ standing, done, total: members.length }),
      tone: MissionWaveWording.standingTone(standing),
      total: members.length,
      done,
      tickets: MissionWaveRows.tickets({
        members,
        repository: props.repository,
      }),
    };
  }

  private static doneGroup(props: {
    finished: BucketedItem[];
    repository: string | null;
  }): MissionWave {
    const total = props.finished.length;
    return {
      number: null,
      title: MissionWaveWording.DONE_GROUP,
      standing: 'done',
      label: MissionWaveWording.doneGroupPill(total),
      tone: MissionWaveWording.standingTone('done'),
      total,
      done: total,
      tickets: MissionWaveRows.tickets({
        members: props.finished,
        repository: props.repository,
      }),
    };
  }

  private static tickets(props: {
    members: BucketedItem[];
    repository: string | null;
  }): MissionWaveTicket[] {
    return props.members.map((member) => {
      const { item } = member;
      const state = MissionWaveRows.stateOf(member);
      return {
        id: item.ticket.id,
        reference: MissionWording.reference(item.ticket.id, props.repository),
        title: item.ticket.title,
        state,
        label: MissionWording.ticketStateLabel(state),
        tone: MissionWaveWording.ticketTone(state),
      };
    });
  }

  private static stateOf({ bucket, item }: BucketedItem): MissionTicketState {
    if (bucket === 'done') return 'done';
    if (bucket === 'blocked') return 'blocked';
    if (bucket === 'awaitingHuman') return 'awaitingYou';
    if (bucket === 'startable') return 'ready';
    return bucket === 'mergeable' || item.ticket.status === 'in-review'
      ? 'inReview'
      : 'building';
  }
}
