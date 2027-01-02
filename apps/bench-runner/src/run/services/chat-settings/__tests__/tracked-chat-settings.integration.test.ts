import { setTimeout as sleep } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { ClaudeBench } from '#src/run/services/chat-settings/__tests__/support/claude-bench.ts';
import { ClaudeChat } from '#src/run/services/chat-settings/__tests__/support/claude-chat.ts';
import { TrackedChatSettings } from '#src/run/services/chat-settings/tracked-chat-settings.ts';
import { IsolatedClaude } from '#src/run/services/task-run/agent-run-options/__tests__/support/isolated-claude.ts';

const claudePath = IsolatedClaude.installedBinary();
const skipped =
  claudePath === undefined
    ? ` (skipped: no Claude Code binary is installed for ${process.platform}-${process.arch})`
    : '';

const firstModel = 'claude-haiku-5-5';
const secondModel = 'claude-sonnet-5-6';
const limitMs = runnerConfig.chatSettingsTimeoutMs;

const bench = new ClaudeBench();

beforeAll(async () => {
  if (claudePath !== undefined) {
    await bench.install();
  }
}, 120_000);
afterAll(() => bench.remove());

describe.skipIf(claudePath === undefined)(
  `Chat settings on the real Claude Code${skipped}`,
  () => {
    it('answers both changes while a PostToolUse hook holds a step, and uses them', async () => {
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const chat = new ClaudeChat({
        options: bench.options({ model: firstModel }, () => {
          held.resolve();
          return release.promise;
        }),
      });

      try {
        const first = bench.turnOf(chat);
        await held.promise;
        const answered = Promise.all([
          chat.session.setModel(secondModel),
          chat.session.applyFlagSettings({ effortLevel: 'low' }),
        ]).then(() => 'answered');
        await expect(
          Promise.race([answered, sleep(limitMs, 'late', { ref: false })]),
        ).resolves.toBe('answered');
        release.resolve();

        const { asked } = await first;
        expect(asked.map(({ model }) => model)).toEqual([
          firstModel,
          secondModel,
        ]);
        const next = await bench.turnOf(chat);
        expect(next.asked[0]).toEqual({ model: secondModel, effort: 'low' });
      } finally {
        release.resolve();
        chat.close();
      }
    }, 60_000);

    it('starts and resumes a chat with the model and effort of its start line', async () => {
      const started = await bench.oneTurn(
        bench.options({ model: secondModel, effort: 'low' }),
      );
      const resumed = await bench.oneTurn(
        bench.options({
          model: firstModel,
          effort: 'high',
          resumeSessionId: started.sessionId,
        }),
      );

      expect(started.asked[0]).toEqual({ model: secondModel, effort: 'low' });
      expect(resumed.asked[0]).toEqual({ model: firstModel, effort: 'high' });
    }, 60_000);
  },
);

describe.skipIf(claudePath === undefined)(
  `A null setting on the real Claude Code${skipped}`,
  () => {
    it('gives a resumed chat the default for a null asked before it exists', async () => {
      const fresh = await bench.oneTurn(bench.options());
      const started = await bench.oneTurn(
        bench.options({ model: secondModel, effort: 'low' }),
      );
      const resume = { resumeSessionId: started.sessionId };
      const settings = new TrackedChatSettings({
        start: resume,
        writer: { diagnostic: () => undefined },
        timeoutMs: limitMs,
      });

      await settings.apply({ model: null, effort: null }, Date.now());
      const chat = new ClaudeChat({
        options: settings.startOptions(bench.options(resume)),
      });
      try {
        settings.attach(chat.session);

        const { asked } = await bench.turnOf(chat);

        expect(asked[0]).toEqual(fresh.asked[0]);
        expect(asked[0]?.model).not.toBe(secondModel);
      } finally {
        chat.close();
      }
    }, 60_000);

    it('changes a live chat and goes back to the default for null', async () => {
      const diagnostics: string[] = [];
      const settings = new TrackedChatSettings({
        start: {},
        writer: { diagnostic: (text) => diagnostics.push(text) },
        timeoutMs: limitMs,
      });
      const chat = new ClaudeChat({ options: bench.options() });

      try {
        settings.attach(chat.session);
        const initial = await bench.turnOf(chat);
        await settings.apply({ model: secondModel, effort: 'low' }, Date.now());
        const changed = await bench.turnOf(chat);
        await settings.apply({ model: null, effort: null }, Date.now());
        const back = await bench.turnOf(chat);

        expect(changed.asked[0]).toEqual({ model: secondModel, effort: 'low' });
        expect(back.asked[0]).toEqual(initial.asked[0]);
        expect(diagnostics).toEqual([]);
      } finally {
        chat.close();
      }
    }, 60_000);
  },
);
