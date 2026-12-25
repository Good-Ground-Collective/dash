import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  MentionsDatabase,
  mentionConnections,
  mentionPeople,
} from '#src/mentions/__tests__/support/mentions-database.ts';
import { MentionWorkspacesRig } from '#src/mentions/__tests__/support/workspaces/mention-workspaces-rig.ts';
import { SyntheticMentions } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

const { ada, grace } = mentionPeople;
const adaHere = { userId: ada, workspaceId: foundingWorkspaceId };
const graceHere = { userId: grace, workspaceId: foundingWorkspaceId };

class Comments {
  /** A comment naming Ada and Grace, written now so the seven day window keeps it. */
  static namingBoth() {
    return SyntheticMentions.github({
      author: { handle: 'hopper', name: 'hopper', accountType: 'User' },
      createdAt: new Date().toISOString(),
      mentions: [
        { handle: 'ada-example', quoted: false },
        { handle: 'grace-example', quoted: false },
      ],
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_workspaces',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.linkGithub({ userId: ada, login: 'ada-example' });
  await store?.linkGithub({ userId: grace, login: 'grace-example' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'one comment read several ways in a workspace',
  () => {
    it('stays one mention from a guest token read and then the installation’s webhook', async () => {
      const database = MentionsDatabase.required(store);
      const rig = new MentionWorkspacesRig({ store: database });
      await rig.install(foundingWorkspaceId);
      await database.addGithubGuest({
        id: mentionConnections.githubGuest,
        connectedBy: ada,
        viewerLogin: 'ada-example',
      });
      const written = Comments.namingBoth();
      rig.github.mentions = [written];

      await rig.read(mentionConnections.githubGuest);
      await rig.deliver([written]);

      expect(await rig.kept()).toEqual([adaHere, graceHere]);
    });

    it('stays one mention from two Jira connections of one person', async () => {
      const database = MentionsDatabase.required(store);
      const rig = new MentionWorkspacesRig({ store: database });
      for (const [id, email] of [
        [mentionConnections.jiraSite, 'ada@example.com'],
        [mentionConnections.adaSecondJiraSite, 'ada.example@example.com'],
      ] as const) {
        await database.addJiraSite({
          id,
          email,
          connectedBy: ada,
          accountId: 'acct-ada',
        });
      }
      rig.jira.mentions = [
        SyntheticMentions.jira({ createdAt: new Date().toISOString() }),
      ];

      await rig.read(mentionConnections.jiraSite);
      await rig.read(mentionConnections.adaSecondJiraSite);

      expect(await rig.kept()).toEqual([adaHere]);
    });

    it('is one mention each for two people who connected the same organization', async () => {
      const database = MentionsDatabase.required(store);
      const rig = new MentionWorkspacesRig({ store: database });
      await database.addGithubGuest({
        id: mentionConnections.githubGuest,
        connectedBy: ada,
        viewerLogin: 'ada-example',
      });
      await database.addGithubGuest({
        id: mentionConnections.graceGithubGuest,
        connectedBy: grace,
        viewerLogin: 'grace-example',
      });
      rig.github.mentions = [Comments.namingBoth()];

      await rig.read(mentionConnections.githubGuest);
      await rig.read(mentionConnections.graceGithubGuest);

      expect(await rig.kept()).toEqual([adaHere, graceHere]);
    });
  },
);

describe.skipIf(databaseUrl === null)('mentions across workspaces', () => {
  it('is a mention in each workspace whose connection read it', async () => {
    const database = MentionsDatabase.required(store);
    const rig = new MentionWorkspacesRig({ store: database });
    const workspaceId = await database.addWorkspace({ memberOf: ada });
    await database.addGithubGuest({
      id: mentionConnections.githubGuest,
      connectedBy: ada,
      viewerLogin: 'ada-example',
    });
    await database.addGithubGuest({
      id: mentionConnections.adaOtherWorkspaceGithubGuest,
      workspaceId,
      connectedBy: ada,
      viewerLogin: 'ada-example',
    });
    rig.github.mentions = [Comments.namingBoth()];

    await rig.read(mentionConnections.githubGuest);
    await rig.read(mentionConnections.adaOtherWorkspaceGithubGuest);

    expect(await rig.kept()).toEqual([{ userId: ada, workspaceId }, adaHere]);
  });

  it('collects nothing for a person who is only in another workspace than the installation, or has left it', async () => {
    const database = MentionsDatabase.required(store);
    const rig = new MentionWorkspacesRig({ store: database });
    await rig.install(foundingWorkspaceId);
    await database.addWorkspace({ memberOf: grace, only: true });
    await database.leave(ada);

    expect(await rig.deliver([Comments.namingBoth()])).toBe(0);
    expect(await rig.kept()).toEqual([]);
  });

  it('collects for the members of the installation’s workspace, in that workspace', async () => {
    const database = MentionsDatabase.required(store);
    const rig = new MentionWorkspacesRig({ store: database });
    const workspaceId = await database.addWorkspace({
      memberOf: grace,
      only: true,
    });
    await rig.install(workspaceId);

    await rig.deliver([Comments.namingBoth()]);

    expect(await rig.kept()).toEqual([{ userId: grace, workspaceId }]);
  });
});
