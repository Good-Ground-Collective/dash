import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import { Colleague } from '#src/tasks/__tests__/support/people/colleague.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const tokenLabel = 'Ada’s personal subscription';
const missionUrl = `/objectives/${taskObjectives.githubEpic}/mission`;

let missions: MissionStartHarness;
let harness: TasksHarness;
let colleague: Colleague;
let claudeTokenId: string;
let taskId: string;
beforeEach(async () => {
  missions = await MissionStartHarness.start();
  harness = missions.harness;
  colleague = new Colleague({ missions });
  claudeTokenId = await harness.world.claudeTokens.lend({
    agentId: missions.agentId,
    ownerUserId: harness.ownerId(),
    label: tokenLabel,
  });
  const started = await missions.begin({ claudeTokenId });
  taskId = startedMissionSchema.parse(started.body).taskId;
  await harness.world.tasks.claim({
    workspaceId: foundingWorkspaceId,
    benchId: missions.deskId,
    taskId,
    now: new Date(),
  });
});
afterEach(async () => {
  await harness.stop();
});

describe('a mission pinned to its starter’s Claude token', () => {
  it('names the token to its starter', async () => {
    const answer = await colleague.get(missionUrl, harness.cookie);

    expect(answer.body).toMatchObject({ missionChat: { claudeTokenId } });
    expect(await colleague.stored(taskId)).toMatchObject({
      claudeTokenId,
      claudeTokenPinId: claudeTokenId,
    });
  });

  it('shows a colleague neither the token’s id nor its label on any route', async () => {
    const { threadId } = await colleague.stored(taskId);

    const answers = [
      await colleague.post(`/api/tasks/${taskId}/messages`, { text: 'Hi' }),
      ...(await Promise.all(
        [
          '/api/tasks/threads',
          `/api/tasks/threads/${threadId}`,
          `/api/tasks/${taskId}`,
          `/api/tasks/${taskId}/transcript`,
          '/api/tasks/settings',
          '/api/tasks/benches',
          `/objectives/${taskObjectives.githubEpic}/tasks`,
          missionUrl,
        ].map((url) => colleague.get(url)),
      )),
      await colleague.post(`/api/tasks/${taskId}/interrupt`),
      await colleague.post(`/api/tasks/${taskId}/cancel`),
    ];

    expect(answers.map((answer) => answer.statusCode)).toEqual([
      201, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200,
    ]);
    expect(answers.at(-3)?.body).toMatchObject({
      missionChat: { taskId, claudeTokenId: null },
    });
    const bodies = JSON.stringify(answers.map((answer) => answer.body));
    expect(bodies).toContain(taskId);
    expect(bodies).not.toContain(claudeTokenId);
    expect(bodies).not.toContain(tokenLabel);
  });
});
