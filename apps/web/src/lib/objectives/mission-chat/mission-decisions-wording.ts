/** The words of the mission's waiting decisions. */
export class MissionDecisionsWording {
  static readonly HEADING = 'Decisions';
  static readonly OPEN = 'Open';
  static readonly ANSWER = 'Answer';

  static waiting(count: number): string {
    return `${String(count)} ${count === 1 ? 'decision' : 'decisions'} waiting`;
  }
}
