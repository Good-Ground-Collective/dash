import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';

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
import { StoredMissionRecall } from '#src/memory/services/mission-recall/mission-recall.ts';
import { MissionMemoryRoutes } from '#src/memory/exposures/mission-memory-routes/mission-memory-routes.ts';
import {
  DrizzleObjectiveRecordReader,
  type ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const memoryModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  notes:
    z.custom<
      Pick<MissionNoteRepository, 'store' | 'currentFor' | 'insertFromQuestion'>
    >(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'placementsFor'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/**
 * What a mission remembers: the decisions, problems, observations and handoffs agents write for an
 * epic or initiative, filed by owner and scope key. `notes` takes them in from the mailbox,
 * refusing a note over 500 characters, a fourth observation for one ticket, and a `replaces` that
 * names no current note. Notes stay when the key that wrote them is deleted. `decisions` keeps
 * what the owner decided by answering a question.
 * `GET /api/agents/:reporterName/missions/memory` answers a key with `heartbeat:write` the recall
 * set of one epic or initiative, which the bench keeps a copy of for its agents.
 */
export class MemoryModule implements HttpModule {
  readonly notes: MissionNoteIntake;
  readonly decisions: QuestionDecisions;
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof memoryModulePropsSchema>) {
    const props = memoryModulePropsSchema.parse(input);
    this.notes = new StoredMissionNoteIntake({
      notes: props.notes,
      principals: props.principals,
    });
    this.decisions = new StoredQuestionDecisions({ notes: props.notes });
    const routes = new MissionMemoryRoutes({
      authentication: props.authentication,
      principals: props.principals,
      recall: new StoredMissionRecall({
        notes: props.notes,
        objectives: props.objectives,
      }),
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Notes are stored in `database`, and objectives are read from it. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'agentAuthentication'>;
  }): MemoryModule {
    const { database } = props;
    return new MemoryModule({
      authentication: props.auth.agentAuthentication,
      objectives: new DrizzleObjectiveRecordReader({ database }),
      notes: new DrizzleMissionNoteRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
    });
  }
}
