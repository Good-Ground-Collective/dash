import { missionActions } from '@good-ground-collective/agentic-communication-standards';
import type {
  BucketedItem,
  MissionUnlistedItem,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

const knownActions = new Set<string>(missionActions);

/**
 * The items whose action this version of Dash has no word for, such as one flight-rules adds
 * later. Dash shows them with the action as written, and never takes one for work the
 * orchestrator will do or work that waits on you.
 */
export class MissionUnlistedActions {
  static isKnown(action: string): boolean {
    return knownActions.has(action);
  }

  static of(props: {
    items: BucketedItem[];
    repository: string | null;
  }): MissionUnlistedItem[] {
    return props.items
      .filter(({ item }) => !MissionUnlistedActions.isKnown(item.action))
      .map(({ item }) => ({
        id: item.ticket.id,
        reference: MissionWording.reference(item.ticket.id, props.repository),
        title: item.ticket.title,
        action: item.action,
        pullReference:
          item.pr === null ? null : MissionWording.reference(item.pr.number),
      }));
  }
}
