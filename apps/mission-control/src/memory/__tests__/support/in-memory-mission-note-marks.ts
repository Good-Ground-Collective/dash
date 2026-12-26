import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';

/** Mission note marks held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionNoteMarks implements MissionNoteMarkRepository {
  private readonly resumes = new Map<string, Date>();
  private readonly sightings = new Map<string, Date>();

  async recordResume(props: { key: MissionNoteKey; at: Date }): Promise<void> {
    this.resumes.set(InMemoryMissionNoteMarks.addressOf(props.key), props.at);
  }

  async recordSeen(props: {
    key: MissionNoteKey;
    ownerUserId: string;
    at: Date;
  }): Promise<void> {
    const address = InMemoryMissionNoteMarks.sightingOf(props);
    const seenAt = this.sightings.get(address);
    this.sightings.set(
      address,
      seenAt !== undefined && seenAt > props.at ? seenAt : props.at,
    );
  }

  async find(props: {
    key: MissionNoteKey;
    ownerUserId: string;
  }): Promise<MissionNoteMarkRecord | null> {
    const resumedAt =
      this.resumes.get(InMemoryMissionNoteMarks.addressOf(props.key)) ?? null;
    const seenAt =
      this.sightings.get(InMemoryMissionNoteMarks.sightingOf(props)) ?? null;
    return resumedAt === null && seenAt === null ? null : { resumedAt, seenAt };
  }

  private static sightingOf(props: {
    key: MissionNoteKey;
    ownerUserId: string;
  }): string {
    return JSON.stringify([
      props.ownerUserId,
      InMemoryMissionNoteMarks.addressOf(props.key),
    ]);
  }

  private static addressOf(key: MissionNoteKey): string {
    return JSON.stringify([
      key.workspaceId,
      key.repository,
      key.scopeKind,
      key.scopeId,
    ]);
  }
}
