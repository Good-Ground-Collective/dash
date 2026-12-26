import type { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { TaskChatModule } from '#src/tasks/chat/module.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { DrizzleDepartedStarterTaskRepository } from '#src/tasks/repositories/departed-starter-tasks/departed-starter-task-repository.ts';
import { DrizzleMissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import type { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { StoredDepartedStarterStop } from '#src/tasks/services/departed-starter-stop/departed-starter-stop.ts';
import { DepartureStoppingTaskSweep } from '#src/tasks/services/departed-starter-stop/departure-stopping-task-sweep.ts';
import type { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { MembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

/** Builds, on the database, the sweep that ends tasks nothing else will, and has the work of people who left its workspace stopped as they leave. */
export class DrizzleTaskSweepModule {
  static on(props: {
    database: Database;
    tasks: DrizzleTaskRepository;
    announcements: ThreadedTaskAnnouncements;
    chat: Pick<TaskChatModule, 'chatTasks' | 'messages'>;
    principals: DrizzleServicePrincipalRepository;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    membershipChanges: Pick<MembershipChanges, 'onDeparture'>;
  }) {
    const { database, chat } = props;
    const departures = new StoredDepartedStarterStop({
      ...props,
      departed: new DrizzleDepartedStarterTaskRepository({ database }),
      missions: new StoredMissionRunControls({
        ...props,
        chatTasks: chat.chatTasks,
        controls: new DrizzleMissionRunControlRepository({ database }),
      }),
    });
    props.membershipChanges.onDeparture(async (departure) => {
      await departures.stop({ now: new Date(), departure });
    });

    return {
      sweep: new DepartureStoppingTaskSweep({
        departures,
        sweep: new EndingTaskSweep({
          ...props,
          chatTasks: chat.chatTasks,
          messages: chat.messages,
        }),
      }),
    } satisfies { sweep: TaskSweep };
  }
}
