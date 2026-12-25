/** The words an epic’s page uses for the initiative mission that covers it. */
export class MissionCoverWording {
  static readonly PART_OF = 'Part of';

  static stopWarning(initiativeTitle: string): string {
    return `This stops the mission for the whole initiative ${initiativeTitle}.`;
  }
}
