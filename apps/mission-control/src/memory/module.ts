import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import {
  DrizzlePersonNames,
  type PersonNames,
} from '#src/auth/repositories/person-names/person-names.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { MissionMemoryRoutes } from '#src/memory/exposures/mission-memory-routes/mission-memory-routes.ts';
import { ObjectiveNoteRoutes } from '#src/memory/exposures/objective-note-routes/objective-note-routes.ts';
import {
  DrizzleMissionNoteMarkRepository,
  type MissionNoteMarkRepository,
} from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';
import {
  DrizzleMissionNoteRepository,
  type MissionNoteRepository,
} from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import {
  type MissionNoteIntake,
  StoredMissionNoteIntake,
} from '#src/memory/services/mission-note-intake/mission-note-intake.ts';
import {
  MarkedMissionResumes,
  type MissionResumes,
} from '#src/memory/services/mission-resumes/mission-resumes.ts';
import { StoredMissionRecall } from '#src/memory/services/mission-recall/mission-recall.ts';
import { StoredObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import {
  type QuestionDecisions,
  StoredQuestionDecisions,
} from '#src/memory/services/question-decisions/question-decisions.ts';
import {
  DrizzleObjectiveRecordReader,
  type ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const memoryModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  notes:
    z.custom<
      Pick<
        MissionNoteRepository,
        | 'store'
        | 'find'
        | 'listNewestFirst'
        | 'edit'
        | 'delete'
        | 'currentFor'
        | 'insertFromQuestion'
      >
    >(),
  marks:
    z.custom<
      Pick<MissionNoteMarkRepository, 'find' | 'recordSeen' | 'recordResume'>
    >(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  objectives:
    z.custom<Pick<ObjectiveRecordReader, 'recordsFor' | 'placementsFor'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  liveEvents: z.custom<LiveEvents>(),
  people: z.custom<PersonNames>(),
});

/**
 * What a mission remembers: the decisions, problems, observations and handoffs agents write for an
 * epic or initiative, filed by workspace and scope key. `notes` takes them in from the mailbox,
 * refusing a note over 500 characters, a fourth observation for one ticket, and a `replaces` that
 * names no current note. Notes stay when the key that wrote them is deleted. `decisions` keeps
 * what the owner decided by answering a question. `resumes` records that a mission resumed over
 * a scope, which marks the notes received since as new. Members of the workspace read, edit and
 * delete notes, and mark them seen for themselves, at `/objectives/:id/notes`; every change is
 * announced to the workspace, and a sighting to its reader, as `mission.notes-changed`.
 * `GET /api/agents/:reporterName/missions/memory` answers a key with `heartbeat:write` the recall
 * set of one epic or initiative, which the bench keeps a copy of for its agents.
 */
export class MemoryModule implements HttpModule {
  readonly notes: MissionNoteIntake;
  readonly decisions: QuestionDecisions;
  readonly resumes: MissionResumes;
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof memoryModulePropsSchema>) {
    const props = memoryModulePropsSchema.parse(input);
    this.notes = new StoredMissionNoteIntake({
      notes: props.notes,
      principals: props.principals,
      liveEvents: props.liveEvents,
    });
    this.decisions = new StoredQuestionDecisions({
      notes: props.notes,
      liveEvents: props.liveEvents,
    });
    this.resumes = new MarkedMissionResumes({ marks: props.marks });
    const objectiveNoteRoutes = new ObjectiveNoteRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      notes: new StoredObjectiveNotes({
        objectives: props.objectives,
        notes: props.notes,
        marks: props.marks,
        liveEvents: props.liveEvents,
        people: props.people,
      }),
    });
    const missionMemoryRoutes = new MissionMemoryRoutes({
      authentication: props.authentication,
      recall: new StoredMissionRecall({
        notes: props.notes,
        objectives: props.objectives,
      }),
    });
    this.plugin = async (app) => {
      objectiveNoteRoutes.register(app);
      missionMemoryRoutes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Notes are stored in `database`, and objectives are read from it. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity' | 'agentAuthentication'>;
    liveEvents: LiveEvents;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): MemoryModule {
    const { database } = props;
    return new MemoryModule({
      authentication: props.auth.agentAuthentication,
      notes: new DrizzleMissionNoteRepository({ database }),
      marks: new DrizzleMissionNoteMarkRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      objectives: new DrizzleObjectiveRecordReader({ database }),
      identity: props.auth.identity,
      workspaces: props.workspaces,
      liveEvents: props.liveEvents,
      people: new DrizzlePersonNames({ database }),
    });
  }
}
