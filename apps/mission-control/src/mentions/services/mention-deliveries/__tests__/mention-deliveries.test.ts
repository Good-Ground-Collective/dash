import type {
  Mention,
  WebhookMentionReader,
  WebhookPayload,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { MentionRecipientRepository } from '#src/mentions/repositories/mention-recipients/mention-recipient-repository.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { WebhookMentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const installationConnection = '00000000-0000-4000-8000-0000000000c9';
const grace = {
  userId: '00000000-0000-4000-8000-0000000000a2',
  login: 'Grace-Example',
};

const delivery = {
  provider: 'github',
  deliveryId: 'delivery-1',
  event: 'issue_comment',
  action: 'created',
  installationId: '777',
  installationChange: null,
} as const;

const hopper: Mention['author'] = {
  handle: 'hopper-example',
  name: 'hopper-example',
  accountType: 'User',
};

const elsewhere = '00000000-0000-4000-8000-0000000000b0';

class Fixture {
  readonly mentions = new InMemoryMentions();
  readonly members = new Map<string, string>([
    [ada.userId, foundingWorkspaceId],
    [grace.userId, foundingWorkspaceId],
  ]);
  readonly lookedUp: string[][] = [];
  written: Mention[] = [];
  payload: WebhookPayload | null = {};

  readonly reader: WebhookMentionReader = {
    read: () => this.written,
  };

  readonly people: MentionRecipientRepository = {
    githubPeople: async ({ logins, workspaceId }) => {
      this.lookedUp.push([...logins]);
      return this.membersOf(workspaceId).filter((person) =>
        logins.some(
          (login) => login.toLowerCase() === person.login.toLowerCase(),
        ),
      );
    },
    githubPeopleOf: async ({ userIds, workspaceId }) =>
      this.membersOf(workspaceId).filter(({ userId }) =>
        userIds.includes(userId),
      ),
  };

  deliveries(props: { reader?: WebhookMentionReader | null } = {}) {
    return new WebhookMentionDeliveries({
      reader: props.reader === undefined ? this.reader : props.reader,
      payloads: { payload: async () => this.payload },
      people: this.people,
      mentions: this.mentions,
      connections: {
        connectionsForInstallations: async () =>
          new Map([
            [
              '777',
              {
                connectionId: installationConnection,
                workspaceId: foundingWorkspaceId,
              },
            ],
          ]),
      },
      collection: new StoringMentionCollection({
        filter: new RuledMentionNoiseFilter(),
        mentions: this.mentions,
        attention: new RecordingMentionAttention(),
      }),
    });
  }

  private membersOf(workspaceId: string) {
    return [{ userId: ada.userId, login: 'Ada-Example' }, grace].filter(
      ({ userId }) => this.members.get(userId) === workspaceId,
    );
  }
}

describe('WebhookMentionDeliveries collecting', () => {
  it('keeps a mention for the Dash person whose linked GitHub account it names, against the installation', async () => {
    const fixture = new Fixture();
    fixture.written = [
      SyntheticMentions.github({ createdAt: new Date().toISOString() }),
    ];

    const stored = await fixture.deliveries().collectFrom(delivery);

    expect(stored).toBe(1);
    expect(fixture.mentions.kept).toMatchObject([
      { userId: ada.userId, connectionId: installationConnection },
    ]);
  });

  it('keeps one mention for each person it names, and none for someone Dash does not know', async () => {
    const fixture = new Fixture();
    fixture.written = [
      SyntheticMentions.github({
        createdAt: new Date().toISOString(),
        author: hopper,
        mentions: [
          { handle: 'ada-example', quoted: false },
          { handle: 'grace-example', quoted: false },
          { handle: 'stranger-example', quoted: false },
        ],
      }),
    ];

    await fixture.deliveries().collectFrom(delivery);

    expect(fixture.mentions.kept.map(({ userId }) => userId).sort()).toEqual(
      [ada.userId, grace.userId].sort(),
    );
    expect(fixture.lookedUp).toEqual([
      ['ada-example', 'grace-example', 'stranger-example'],
    ]);
  });

  it('applies the noise rules for each person', async () => {
    const fixture = new Fixture();
    fixture.written = [
      SyntheticMentions.github({
        createdAt: new Date().toISOString(),
        author: {
          handle: 'ada-example',
          name: 'ada-example',
          accountType: 'User',
        },
        mentions: [
          { handle: 'ada-example', quoted: false },
          { handle: 'grace-example', quoted: false },
        ],
      }),
    ];

    await fixture.deliveries().collectFrom(delivery);

    expect(fixture.mentions.kept).toMatchObject([{ userId: grace.userId }]);
  });
});

describe('WebhookMentionDeliveries edits', () => {
  it('forgets what a person holds when an edit no longer names anyone', async () => {
    const fixture = new Fixture();
    const original = SyntheticMentions.github({
      createdAt: new Date().toISOString(),
    });
    fixture.written = [original];
    const deliveries = fixture.deliveries();
    await deliveries.collectFrom(delivery);
    expect(fixture.mentions.kept).toHaveLength(1);

    fixture.written = [{ ...original, text: 'approve this?', mentions: [] }];
    await deliveries.collectFrom(delivery);

    expect(fixture.mentions.kept).toEqual([]);
  });

  it('collects a person who is both named and holding a row once', async () => {
    const fixture = new Fixture();
    const original = SyntheticMentions.github({
      createdAt: new Date().toISOString(),
    });
    fixture.written = [original];
    const deliveries = fixture.deliveries();
    await deliveries.collectFrom(delivery);

    fixture.written = [{ ...original, text: '@ada-example now?' }];
    const stored = await deliveries.collectFrom(delivery);

    expect(stored).toBe(0);
    expect(fixture.mentions.kept).toMatchObject([
      { text: '@ada-example now?' },
    ]);
  });
});

describe('WebhookMentionDeliveries repeats and gaps', () => {
  it('keeps a redelivered comment once', async () => {
    const fixture = new Fixture();
    fixture.written = [
      SyntheticMentions.github({ createdAt: new Date().toISOString() }),
    ];
    const deliveries = fixture.deliveries();

    await deliveries.collectFrom(delivery);
    const again = await deliveries.collectFrom(delivery);

    expect(again).toBe(0);
    expect(fixture.mentions.kept).toHaveLength(1);
  });

  it('keeps nothing when the delivery is gone or no integration reads mentions', async () => {
    const fixture = new Fixture();
    fixture.written = [
      SyntheticMentions.github({ createdAt: new Date().toISOString() }),
    ];
    fixture.payload = null;
    expect(await fixture.deliveries().collectFrom(delivery)).toBe(0);

    fixture.payload = {};
    expect(
      await fixture.deliveries({ reader: null }).collectFrom(delivery),
    ).toBe(0);
    expect(fixture.mentions.kept).toEqual([]);
  });
});

describe('WebhookMentionDeliveries workspaces', () => {
  it('collects nothing for a person who is only in another workspace than the installation', async () => {
    const fixture = new Fixture();
    fixture.members.set(ada.userId, elsewhere);
    fixture.written = [
      SyntheticMentions.github({ createdAt: new Date().toISOString() }),
    ];

    expect(await fixture.deliveries().collectFrom(delivery)).toBe(0);
    expect(fixture.mentions.kept).toEqual([]);
  });

  it.each([
    ['no installation', null],
    ['an installation that is not recorded', '999'],
  ])(
    'collects nothing, and looks nobody up, for a delivery with %s',
    async (_case, installationId) => {
      const fixture = new Fixture();
      fixture.written = [
        SyntheticMentions.github({ createdAt: new Date().toISOString() }),
      ];

      const stored = await fixture
        .deliveries()
        .collectFrom({ ...delivery, installationId });

      expect(stored).toBe(0);
      expect(fixture.lookedUp).toEqual([]);
      expect(fixture.mentions.kept).toEqual([]);
    },
  );

  it('forgets only what this workspace holds when an edit no longer names someone', async () => {
    const fixture = new Fixture();
    const original = SyntheticMentions.github({
      createdAt: new Date().toISOString(),
    });
    await fixture.mentions.store({
      userId: ada.userId,
      workspaceId: elsewhere,
      connectionId: null,
      mentions: [original],
    });
    fixture.written = [original];
    const deliveries = fixture.deliveries();
    await deliveries.collectFrom(delivery);

    fixture.written = [{ ...original, text: 'approve this?', mentions: [] }];
    await deliveries.collectFrom(delivery);

    expect(fixture.mentions.kept).toMatchObject([{ workspaceId: elsewhere }]);
  });
});
