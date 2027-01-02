import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  foundingDesk,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { ReportedChatSessionOptions } from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import { TaskNotFoundError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
let options: ReportedChatSessionOptions;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
  options = new ReportedChatSessionOptions({
    tasks: services.world.tasks,
    sessionOptions: services.world.sessionOptions,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const asAda = { userId: taskIds.ada, workspaceId: foundingWorkspaceId };
const elsewhere = { ...asAda, workspaceId: taskIds.otherWorkspace };
const { REPORT: report } = SessionOptionReports;

describe('ReportedChatSessionOptions', () => {
  const reported = async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchChat.reportSessionOptions({
      ...foundingDesk,
      taskId: task.id,
      claimId,
      options: report,
    });
    return task;
  };

  it('answers a chat its models, current model and commands', async () => {
    const task = await reported();

    const models = await options.models({ task });
    const commands = await options.commands({ ...asAda, taskId: task.id });

    expect(models).toEqual({
      models: report.models,
      currentModel: report.currentModel,
    });
    expect(commands).toEqual(report.commands);
  });

  it('offers a task that is not a chat nothing, whatever a comparable chat reported', async () => {
    await reported();
    const task = await services.asked();

    const models = await options.models({ task });
    const commands = await options.commands({ ...asAda, taskId: task.id });

    expect(models).toEqual({ models: [], currentModel: null });
    expect(commands).toEqual([]);
  });

  it('refuses the commands of a task of another workspace', async () => {
    const { id: taskId } = await reported();

    await expect(options.commands({ ...elsewhere, taskId })).rejects.toThrow(
      TaskNotFoundError,
    );
  });
});
