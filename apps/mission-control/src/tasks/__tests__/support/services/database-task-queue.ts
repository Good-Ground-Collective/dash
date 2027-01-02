import { z } from 'zod';

import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { RepositoryAgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { OwnedTaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const databaseTaskQueuePropsSchema = z.object({
  store: z.custom<TasksDatabase>(),
});

/** The task queue over the test Postgres, with nothing listening for changes. */
export class DatabaseTaskQueue extends OwnedTaskQueue {
  constructor(props: z.input<typeof databaseTaskQueuePropsSchema>) {
    const { store } = databaseTaskQueuePropsSchema.parse(props);
    const { database, threads, tasks, settings } = store;
    const principals = new DrizzleServicePrincipalRepository({ database });
    super({
      benches: new PrincipalOwnedTaskBenches({ principals, settings }),
      threads,
      tasks,
      announcements: new ThreadedTaskAnnouncements({
        threads,
        changes: new ListenedTaskChanges(),
      }),
      objectives: new StoredObjectiveLinks({
        objectives: new DrizzleObjectiveLinkReader({ database }),
      }),
      capabilities: new ReportedBenchCapabilities({
        principals,
        states: new DrizzleBenchStateRepository({ database }),
      }),
      agents: new RepositoryAgentProfileLookup({
        profiles: new DrizzleAgentProfileRepository({ database }),
        assignments: new DrizzleAgentProfileBenchRepository({ database }),
      }),
      workspaces: new DrizzleWorkspaceRepository({ database }),
    });
  }
}
