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
    await ConnectionArrangements.jiraToken(stage);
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

  /** Answers Jira's admin API for a site's first registration. */
  static async newJiraWebhook(stage: CaseStage): Promise<void> {
    await ConnectionArrangements.jiraToken(stage);
    stage.answering(
      GithubAnswers.at(/\/rest\/webhooks\/1\.0\/webhook$/, {
        self: 'https://jira.invalid/rest/webhooks/1.0/webhook/7',
      }),
    );
  }

  /** Stores a registered webhook for the seeded site, and answers its replacement. */
  static async jiraWebhook(stage: CaseStage): Promise<void> {
    await ConnectionArrangements.jiraToken(stage);
    await stage.run(
      `insert into jira_site_webhook (id, workspace_id, site, sealed_secret, jira_webhook_id) values ('${stage.side.id(28)}', '${stage.side.workspaceId}', '${stage.side.marker}', 'sealed', '7')`,
    );
    stage.answering(
      GithubAnswers.at(/\/rest\/webhooks\/1\.0\/webhook\/7$/, {}),
    );
  }

  /** Answers Atlassian for a service account's check of the seeded site. */
  static async serviceAccount(stage: CaseStage): Promise<void> {
    stage.answering(
      GithubAnswers.at(/\/_edge\/tenant_info$/, { cloudId: 'shared-cloud' }),
    );
    stage.answering(
      GithubAnswers.at(/auth\.atlassian\.com\/oauth\/token$/, {
        access_token: 'service-account-token',
        expires_in: 3600,
      }),
    );
    stage.answering(
      GithubAnswers.at(/\/rest\/api\/3\/myself$/, {
        accountId: 'shared-bot',
        displayName: 'Shared bot',
      }),
    );
    stage.answering(
      GithubAnswers.at(/\/rest\/api\/3\/mypermissions\?/, {
        permissions: Object.fromEntries(
          [
            'BROWSE_PROJECTS',
            'CREATE_ISSUES',
            'EDIT_ISSUES',
            'ADD_COMMENTS',
            'TRANSITION_ISSUES',
            'MODIFY_REPORTER',
          ].map((key) => [key, { havePermission: true }]),
        ),
      }),
    );
  }

  /** Seals the seeded service account's secret as the vault does, and answers its check. */
  static async keptServiceAccount(stage: CaseStage): Promise<void> {
    const id = stage.side.id(29);
    const sealed = new AesGcmTokenCipher({
      secret: stage.config.jiraTokenSecret ?? '',
    }).seal({
      plaintext: 'synthetic-secret',
      context: `${id}:jira-service-account:secret`,
    });
    await stage.run(
      `update jira_service_account set sealed_secret = '${sealed}' where id = '${id}'`,
    );
    await ConnectionArrangements.serviceAccount(stage);
  }

  /** Seals the seeded Jira token, makes its login a site admin, and puts an install of the app on the site. */
  static async installedApp(stage: CaseStage): Promise<void> {
    await ConnectionArrangements.jiraToken(stage);
    stage.answering(
      GithubAnswers.at(/\/_edge\/tenant_info$/, { cloudId: 'shared-cloud' }),
    );
    stage.answering(
      GithubAnswers.at(
        /\/rest\/api\/3\/mypermissions\?permissions=ADMINISTER$/,
        {
          permissions: { ADMINISTER: { havePermission: true } },
        },
      ),
    );
    await stage.run(
      `insert into jira_app_install (installation_id, cloud_id, site, base_url, environment, app_version, installed_at, last_call_at) values ('install-${stage.side.marker}', 'shared-cloud', '${stage.side.marker}', 'https://api.atlassian.com/ex/jira/shared-cloud', 'PRODUCTION', '1', now(), now()) on conflict do nothing`,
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

  /** Seals the seeded Jira token as the vault does. */
  private static async jiraToken(stage: CaseStage): Promise<void> {
    const connectionId = stage.side.id(24);
    const sealed = new AesGcmTokenCipher({
      secret: stage.config.jiraTokenSecret ?? '',
    }).seal({ plaintext: 'jira-token', context: `${connectionId}:jira` });
    await stage.run(
      `update connection_jira_credential set sealed_token = '${sealed}' where connection_id = '${connectionId}'`,
    );
  }
}
