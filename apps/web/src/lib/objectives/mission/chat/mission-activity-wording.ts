import type { MissionActivityState } from '#lib/objectives/mission/chat/mission-activity.ts';

/** The words for what a mission's agent is doing. */
export class MissionActivityWording {
  static label(activity: MissionActivityState): string {
    if (activity.kind === 'working') return activity.step ?? 'Working';
    if (activity.kind === 'paused') return 'Paused';
    return activity.on ?? 'Waiting';
  }
}
