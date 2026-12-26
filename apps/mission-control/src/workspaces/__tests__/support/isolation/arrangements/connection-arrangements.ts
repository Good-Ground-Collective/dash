import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { GithubAnswers } from '#src/workspaces/__tests__/support/isolation/arrangements/github-answers.ts';
import type { CaseStage } from '#src/workspaces/__tests__/support/isolation/cases/contracts/case-stage.ts';

/** What the connection cases need before the target's own member can succeed. */
export class ConnectionArrangements {
  static async githubProjects(stage: CaseStage): Promise<void> {
    stage.answering(GithubAnswers.installationToken());
    stage.answering(
      GithubAnswers.graphql({
        organization: {
          projectsV2: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [{ id: 'PVT_listed', number: 3, title: stage.side.marker }],
          },
        },
      }),
    );
  }

  /** Makes the connection a personal account's, which alone takes a Projects token. */
  static async projectsToken(stage: CaseStage): Promise<void> {
    await stage.run(
      `update connection set account_kind = 'user' where id = '${stage.side.id(20)}'`,
    );
    stage.answering(
      GithubAnswers.user(`${stage.side.marker}-org`, 'read:project'),
    );
  }

  /** Seals the seeded Jira token as the vault does, and answers the search. */
  static async jiraSite(stage: CaseStage): Promise<void> {
    const connectionId = stage.side.id(24);
    const sealed = new AesGcmTokenCipher({
      secret: stage.config.jiraTokenSecret ?? '',
    }).seal({ plaintext: 'jira-token', context: `${connectionId}:jira` });
    await stage.run(
      `update connection_jira_credential set sealed_token = '${sealed}' where connection_id = '${connectionId}'`,
    );
    stage.answering(
      GithubAnswers.at(/\/rest\/api\/3\/search\/jql$/, {
        issues: [
          {
            id: '1',
            key: 'ABC-9',
            fields: {
              summary: `${stage.side.marker} found`,
              issuetype: { name: 'Epic' },
              status: { name: 'To Do', statusCategory: { key: 'new' } },
              updated: '2026-01-01T00:00:00.000+0000',
            },
          },
        ],
        isLast: true,
      }),
    );
  }

  static async newGuest(stage: CaseStage): Promise<void> {
    stage.answering(GithubAnswers.user('shared-login', 'repo, read:org'));
    stage.answering(
      GithubAnswers.at(/\/orgs\/shared-org$/, {
        id: 999,
        login: 'shared-org',
        url: 'https://api.github.com/orgs/shared-org',
        html_url: 'https://github.com/shared-org',
      }),
    );
    stage.answering(
      GithubAnswers.at(/\/orgs\/shared-org\/repos\?/, [
        { full_name: 'shared-org/store', private: true },
      ]),
    );
  }

  static async newJiraSite(stage: CaseStage): Promise<void> {
    stage.answering(
      GithubAnswers.at(/\/rest\/api\/3\/myself$/, {
        accountId: 'shared-account',
        displayName: 'Shared',
      }),
    );
  }
}
