import { afterAll, beforeAll, beforeEach, describe, inject, it } from 'vitest';

import { ResumedChatBench } from '#src/tasks/__tests__/support/chat/resumed-chat-bench.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';

describe.skipIf(inject('databaseUrl') === null)(
  'a resumable chat resumed by a message with settings',
  () => {
    let store: TasksDatabase;
    beforeAll(async () => {
      const serverUrl = inject('databaseUrl');
      if (serverUrl !== null) {
        store = await TasksDatabase.open({
          serverUrl,
          name: 'dash_test_resumed_chat_settings',
        });
      }
    });
    afterAll(async () => {
      await store.close();
    });
    beforeEach(async () => {
      await store.reset();
      await store.claudeTokens.holdOwnTokens();
    });

    it('is assigned with the new model, and without the effort set back to the default', async ({
      expect,
    }) => {
      const bench = new ResumedChatBench({ store });
      const chat = await bench.resumableChat({
        model: 'sonnet',
        effort: 'high',
      });

      await bench.say(chat, { model: 'opus', effort: null });
      const assigned = await bench.claim(chat);

      expect(assigned).toMatchObject({
        model: 'opus',
        resumeSessionId: 'session-1',
      });
      expect(assigned.effort).toBeUndefined();
    });
  },
);
