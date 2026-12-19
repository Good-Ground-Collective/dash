import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  MissionScopeKey,
  type MissionStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';

const markedMissionResumesPropsSchema = z.object({
  marks: z.custom<Pick<MissionNoteMarkRepository, 'recordResume'>>(),
});

export interface MissionResumes {
  /** Records that the mission resumed over the scope of `message` for `ownerUserId`, which marks the notes received since as new. Nothing is recorded for a scope that names no valid key. A failure to record it is logged and never thrown. */
  record(props: { ownerUserId: string; message: MissionStatus }): Promise<void>;
}

/** Keeps the resumes of missions in the marks of their scopes. */
export class MarkedMissionResumes implements MissionResumes {
  private readonly marks: Pick<MissionNoteMarkRepository, 'recordResume'>;

  constructor(props: z.input<typeof markedMissionResumesPropsSchema>) {
    this.marks = markedMissionResumesPropsSchema.parse(props).marks;
  }

  async record(props: {
    ownerUserId: string;
    message: MissionStatus;
  }): Promise<void> {
    const { payload } = props.message;
    const scope = MissionScopeKey.of({
      kind: payload.scope.kind,
      id: payload.scope.id,
      repository: payload.repository,
    });
    if (scope === null) {
      return;
    }

    try {
      await this.marks.recordResume({
        key: {
          ownerUserId: props.ownerUserId,
          repository: scope.repository,
          scopeKind: scope.kind,
          scopeId: scope.id,
        },
        at: new Date(),
      });
    } catch (error) {
      DBOS.logger.warn(`Could not record a mission resume: ${String(error)}`);
    }
  }
}
