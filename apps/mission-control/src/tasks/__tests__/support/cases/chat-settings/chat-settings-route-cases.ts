import { describe, expect, it } from 'vitest';

import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

/** A `settings` value as a request body carries it, usable or not. */
interface SentSettings {
  model?: string | null;
  effort?: string | null;
}

/** A harness with the bench the owner's chats run on. */
interface ChatBench {
  harness: TasksHarness;
  deskId: string;
}

/** What `POST /api/tasks/:taskId/messages` takes as settings, and refuses. */
export class ChatSettingsRouteCases {
  static define(bench: () => ChatBench): void {
    describe('POST /api/tasks/:taskId/messages with settings', () => {
      ChatSettingsRouteCases.accepts(bench);
      ChatSettingsRouteCases.refusesBodies(bench);
      ChatSettingsRouteCases.refusesBench(bench);
    });
  }

  private static async chat({ harness, deskId }: ChatBench) {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const send = (settings: SentSettings | null) =>
      harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/messages`,
        payload: { text: 'Think harder.', settings },
      });
    return { taskId, send };
  }

  private static async takingSettings(bench: ChatBench) {
    const chat = await ChatSettingsRouteCases.chat(bench);
    await bench.harness.report({
      benchPrincipalId: bench.deskId,
      payload: {
        tasks: {
          ready: true,
          chat: true,
          personal: true,
          chatSettings: true,
        },
      },
    });
    return chat;
  }

  private static accepts(bench: () => ChatBench): void {
    it.each([
      {
        body: 'a model and an effort',
        settings: { model: 'opus', effort: 'max' },
        kept: { model: 'opus', effort: 'max' },
      },
      {
        body: 'a null effort',
        settings: { effort: null },
        kept: { effort: null },
      },
      {
        body: 'the model default',
        settings: { model: 'default' },
        kept: { model: null },
      },
      { body: 'an empty object', settings: {}, kept: {} },
    ])('accepts $body', async ({ settings, kept }) => {
      const { taskId, send } =
        await ChatSettingsRouteCases.takingSettings(bench());

      const answer = await send(settings);

      expect(answer.statusCode).toBe(201);
      expect(
        (await ChatScenarios.pending(bench().harness, taskId))[0]?.settings,
      ).toStrictEqual(kept);
    });
  }

  private static refusesBodies(bench: () => ChatBench): void {
    it.each([
      { body: 'null settings', settings: null },
      { body: 'an unknown effort', settings: { effort: 'extreme' } },
      { body: 'a model that starts with a dash', settings: { model: '-p' } },
    ])('answers 400 to $body, and stores nothing', async ({ settings }) => {
      const { taskId, send } =
        await ChatSettingsRouteCases.takingSettings(bench());

      const answer = await send(settings);

      expect(answer.statusCode).toBe(400);
      expect(await ChatScenarios.pending(bench().harness, taskId)).toEqual([]);
    });
  }

  private static refusesBench(bench: () => ChatBench): void {
    it('answers 422 TASK_BENCH_NO_CHAT_SETTINGS for a bench that does not take settings, and stores nothing', async () => {
      const { taskId, send } = await ChatSettingsRouteCases.chat(bench());

      const answer = await send({ model: 'opus' });

      expect(answer).toMatchObject({
        statusCode: 422,
        body: { code: 'TASK_BENCH_NO_CHAT_SETTINGS' },
      });
      expect(await ChatScenarios.pending(bench().harness, taskId)).toEqual([]);
      expect(await bench().harness.storedTask(taskId)).toMatchObject({
        model: null,
      });
    });
  }
}
