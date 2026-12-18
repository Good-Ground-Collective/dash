import { z } from 'zod';

import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import {
  DrizzleMissionNoteRepository,
  type MissionNoteRepository,
} from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import {
  type MissionNoteIntake,
  StoredMissionNoteIntake,
} from '#src/memory/services/mission-note-intake/mission-note-intake.ts';
import {
  type QuestionDecisions,
  StoredQuestionDecisions,
} from '#src/memory/services/question-decisions/question-decisions.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const memoryModulePropsSchema = z.object({
  notes:
    z.custom<Pick<MissionNoteRepository, 'store' | 'insertFromQuestion'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/**
 * What a mission remembers: the decisions, problems, observations and handoffs agents write for an
 * epic or initiative, filed by owner and scope key. `notes` takes them in from the mailbox,
 * refusing a note over 500 characters, a fourth observation for one ticket, and a `replaces` that
 * names no current note. Notes stay when the key that wrote them is deleted. `decisions` keeps
 * what the owner decided by answering a question.
 */
export class MemoryModule {
  readonly notes: MissionNoteIntake;
  readonly decisions: QuestionDecisions;

  constructor(input: z.input<typeof memoryModulePropsSchema>) {
    const props = memoryModulePropsSchema.parse(input);
    this.notes = new StoredMissionNoteIntake({
      notes: props.notes,
      principals: props.principals,
    });
    this.decisions = new StoredQuestionDecisions({ notes: props.notes });
  }

  /** Wires the module from what the composition root already holds. Notes are stored in `database`. */
  static on(props: { database: Database }): MemoryModule {
    const { database } = props;
    return new MemoryModule({
      notes: new DrizzleMissionNoteRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
    });
  }
}
