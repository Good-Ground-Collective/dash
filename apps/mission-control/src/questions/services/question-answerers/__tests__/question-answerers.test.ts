import { describe, expect, it } from 'vitest';

import { OwnerOrStarterQuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';

const account = {
  id: 'bench',
  ownerUserId: 'ada',
  workspaceId: 'founding',
};

class Rule {
  /** The rule over an account that exists or not, and a session Grace started or nobody did. */
  static over(props: {
    known?: boolean;
    starter?: string | null;
  }): OwnerOrStarterQuestionAnswerers {
    return new OwnerOrStarterQuestionAnswerers({
      principals: {
        find: async () =>
          props.known === false
            ? null
            : {
                ...account,
                kind: 'service',
                name: 'Studio Mac',
                email: 'studio-mac@example.com',
                benchId: 'studio-mac',
                agentName: null,
                description: '',
                hue: 'blue',
                scopes: [],
                createdAt: '2026-01-01T00:00:00.000Z',
                personal: false,
              },
      },
      starters: { starterOf: async () => props.starter ?? null },
    });
  }
}

const ask = {
  userId: 'ada',
  workspaceId: 'founding',
  principalId: account.id,
  sessionId: 'session-cache',
  asksPermission: true,
};

describe('who may answer a permission ask', () => {
  it.each([
    { name: 'the agent’s owner', userId: 'ada', starter: null, may: true },
    { name: 'the starter', userId: 'grace', starter: 'grace', may: true },
    { name: 'anyone else', userId: 'noor', starter: 'grace', may: false },
    {
      name: 'anyone but the owner of a session nobody started',
      userId: 'grace',
      starter: null,
      may: false,
    },
  ])('$name: $may', async ({ userId, starter, may }) => {
    await expect(
      Rule.over({ starter }).mayAnswer({ ...ask, userId }),
    ).resolves.toBe(may);
  });

  it.each([
    { name: 'of an unknown account', known: false, workspaceId: 'founding' },
    { name: 'of an account elsewhere', known: true, workspaceId: 'b' },
  ])('is nobody $name', async ({ known, workspaceId }) => {
    await expect(
      Rule.over({ known, starter: 'ada' }).mayAnswer({ ...ask, workspaceId }),
    ).resolves.toBe(false);
  });
});

describe('who may answer any other question', () => {
  it('is every member of the workspace', async () => {
    await expect(
      Rule.over({}).mayAnswer({
        ...ask,
        userId: 'noor',
        asksPermission: false,
      }),
    ).resolves.toBe(true);
  });
});
