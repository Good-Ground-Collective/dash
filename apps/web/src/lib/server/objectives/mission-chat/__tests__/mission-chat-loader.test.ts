import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import { MissionControlMissionChatLoader } from '#lib/server/objectives/mission-chat/mission-chat-loader.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import { ChatAnswers } from '#lib/server/tasks/__tests__/support/chat-answers.ts';
import { TaskVisit } from '#lib/server/tasks/__tests__/support/task-visit.ts';

const loader = new MissionControlMissionChatLoader({
  apiBaseUrl: 'https://api.example.test',
});
const chatTask = SampleTasks.task({ kind: 'chat' });
const chat = { ...SampleMissionChats.in('running'), taskId: chatTask.id };
const missionPath = '/objectives/E_passkeys/mission';

/** A visit to the objective's page whose mission read answers `missionChat`. */
class Visit {
  static of(missionChat: typeof chat | null) {
    return new TaskVisit({
      path: '/objectives/E_passkeys',
      answers: {
        ...ChatAnswers.of({ task: chatTask }),
        [missionPath]: {
          status: 200,
          body: { mission: null, missionChat },
        },
      },
    });
  }

  static event(visit: TaskVisit, depends = vi.fn()) {
    return { ...visit.event, params: { id: 'E_passkeys' }, depends };
  }
}

afterEach(() => vi.restoreAllMocks());

describe('MissionControlMissionChatLoader transcript', () => {
  it('reads the mission chat’s whole transcript under its own load key', async () => {
    const depends = vi.fn();

    const data = await loader.transcript(Visit.event(Visit.of(chat), depends));

    expect(depends).toHaveBeenCalledWith('app:objective-mission-transcript');
    expect(data.missionTranscript).toMatchObject({
      status: 'loaded',
      taskId: chatTask.id,
      entries: [{ seq: 1, text: 'Hello' }],
    });
  });

  it('reads nothing for an objective with no mission chat', async () => {
    const data = await loader.transcript(Visit.event(Visit.of(null)));

    expect(data).toEqual({ missionTranscript: null });
  });

  it('answers a failed transcript when the mission cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const visit = new TaskVisit({
      path: '/objectives/E_passkeys',
      answers: { [missionPath]: { status: 500, body: {} } },
    });

    const data = await loader.transcript(Visit.event(visit));

    expect(data).toEqual({ missionTranscript: { status: 'failed' } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('E_passkeys'));
  });
});

describe('MissionControlMissionChatLoader task', () => {
  it('reads the chat’s task with its open questions, and nothing without a chat', async () => {
    const { fetch } = Visit.of(chat).event;

    expect(await loader.task({ fetch, chat })).toMatchObject({
      status: 'loaded',
      task: { id: chatTask.id, openQuestions: [{ questionId: 'q1' }] },
    });
    expect(await loader.task({ fetch, chat: null })).toBeNull();
  });

  it('answers a failed task when Mission Control does not send it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetch } = new TaskVisit({
      path: '/objectives/E_passkeys',
      answers: { [`/api/tasks/${chatTask.id}`]: { status: 500, body: {} } },
    }).event;

    expect(await loader.task({ fetch, chat })).toEqual({ status: 'failed' });
  });
});
