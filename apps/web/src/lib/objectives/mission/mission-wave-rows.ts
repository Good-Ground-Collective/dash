import type {
  BucketedItem,
  MissionTicketState,
  MissionWave,
  MissionWaveTicket,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

/** The waves of a mission's items: which are done, which is Now, and the rest Blocked. The Now wave lists its tickets with their state. */
export class MissionWaveRows {
  static of(props: {
    items: BucketedItem[];
    repository: string | null;
  }): MissionWave[] {
    const { items } = props;
    const numbers = [...new Set(items.map(({ item }) => item.wave))].sort(
      (a, b) => a - b,
    );
    const open = numbers.filter((number) =>
      items.some(
        ({ bucket, item }) => item.wave === number && bucket !== 'done',
      ),
    );

    return numbers.map((number) => {
      const members = items.filter(({ item }) => item.wave === number);
      const standing = !open.includes(number)
        ? 'done'
        : number === open[0]
          ? 'now'
          : 'blocked';
      return {
        number,
        standing,
        label: MissionWording.standingLabel(standing),
        total: members.length,
        done: members.filter(({ bucket }) => bucket === 'done').length,
        merged: members.filter(
          ({ item }) => item.pr?.state.toLowerCase() === 'merged',
        ).length,
        inReview: members.filter(
          ({ bucket, item }) =>
            bucket !== 'done' && item.ticket.status === 'in-review',
        ).length,
        tickets:
          standing === 'now'
            ? members.map((member) =>
                MissionWaveRows.ticket({
                  member,
                  repository: props.repository,
                }),
              )
            : [],
      };
    });
  }

  private static ticket(props: {
    member: BucketedItem;
    repository: string | null;
  }): MissionWaveTicket {
    const { item } = props.member;
    const state = MissionWaveRows.stateOf(props.member);
    return {
      id: item.ticket.id,
      reference: MissionWording.reference(item.ticket.id, props.repository),
      title: item.ticket.title,
      state,
      label: MissionWording.ticketStateLabel(state),
    };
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
