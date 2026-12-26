import { describe, expect, it } from 'vitest';
import { HttpObjectiveAttention } from '#lib/api/objective-attention/http-objective-attention.ts';

const report = {
  items: [
    {
      ticket: {
        id: 'I_1',
        title: 'Rate-limit sign-in attempts',
        url: 'https://github.com/acme-labs/api/issues/310',
        ref: 'acme-labs/api#310',
        epicId: 'E_1',
        epicTitle: 'Sign-in with passkeys',
      },
      reasons: [
        { kind: 'idle', since: '2026-12-18T10:00:00Z', workingDays: 4 },
      ],
    },
  ],
  incomplete: [{ epicId: 'E_1', epicTitle: 'Sign-in', read: 50, total: null }],
};

describe('HttpObjectiveAttention', () => {
  it('reads what is stuck in the objective, with credentials', async () => {
    const asked: [string, RequestCredentials | undefined][] = [];
    const client = new HttpObjectiveAttention({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        asked.push([String(input), init?.credentials]);
        return Response.json(report);
      },
    });

    const read = await client.attention({ id: 'E/1' });

    expect(asked).toEqual([
      ['https://api.example.test/objectives/E%2F1/attention', 'include'],
    ]);
    expect(read.items[0]?.reasons).toEqual([{ kind: 'idle', workingDays: 4 }]);
    expect(read.incomplete[0]?.read).toBe(50);
  });
});
