import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { GithubAnswers } from '#src/workspaces/__tests__/support/isolation/arrangements/github-answers.ts';
import type { CaseStage } from '#src/workspaces/__tests__/support/isolation/cases/contracts/case-stage.ts';

const none = { totalCount: 0, nodes: [] };

/** What the feed cases need before the target's own member can succeed. */
export class FeedArrangements {
  static async pullDetails(stage: CaseStage): Promise<void> {
    const { marker } = stage.side;
    stage.answering(GithubAnswers.installationToken());
    stage.answering(
      GithubAnswers.graphql({
        repository: {
          pullRequest: {
            body: marker,
            bodyHTML: `<p>${marker}</p>`,
            comments: none,
            reviews: none,
            latestOpinionatedReviews: none,
            reviewRequests: none,
            closingIssuesReferences: none,
          },
        },
      }),
    );
  }

  static async checkJob(stage: CaseStage): Promise<void> {
    const { side } = stage;
    const jobId = side.tag === 'a' ? 111 : 222;
    const url = `https://github.com/${side.marker}-org/store/actions/runs/1`;
    await stage.run(
      `insert into github_check (connection_id, subject_node_id, subject_kind, name, head_sha, kind, state, job_id, synced_at) values ('${side.id(20)}', 'R_shared', 'default_branch', 'ci', 'abc', 'check_run', 'failure', ${jobId}, '2026-01-01')`,
    );
    stage.answering(GithubAnswers.installationToken());
    stage.answering(
      GithubAnswers.at(/\/actions\/jobs\/\d+$/, {
        name: `${side.marker} job`,
        html_url: url,
        run_id: 1,
        head_sha: 'abc',
        conclusion: 'success',
        steps: [],
      }),
    );
    stage.answering(
      GithubAnswers.at(/\/actions\/runs\/1$/, {
        run_number: 1,
        html_url: url,
        head_branch: `${side.marker}-branch`,
      }),
    );
  }

  /** Links the member's GitHub account, so a review can be posted as them. */
  static async postedReview(stage: CaseStage): Promise<void> {
    const { side, config } = stage;
    const sealed = new AesGcmTokenCipher({ secret: config.authSecret }).seal({
      plaintext: 'member-token',
      context: `${side.ownerId}:github:access`,
    });
    await stage.run(
      `insert into linked_account (user_id, provider, external_id, login, url, sealed_access_token) values ('${side.ownerId}', 'github', 'linked-${side.tag}', '${side.marker}-hub', 'https://github.com/${side.marker}-hub', '${sealed}')`,
    );
    await stage.run(
      `update github_pull_request set head_sha = '${'a'.repeat(40)}' where node_id = 'PR_${side.marker}'`,
    );
    stage.answering(
      GithubAnswers.at(/\/pulls\/\d+\/reviews$/, {
        id: 1,
        state: 'COMMENTED',
        html_url: `https://github.com/${side.marker}-org/store/pull/2`,
        submitted_at: '2026-01-01T00:00:00Z',
      }),
    );
  }

  static async trackerFields(stage: CaseStage): Promise<void> {
    stage.answering(GithubAnswers.installationToken());
    stage.answering(
      GithubAnswers.graphql({
        node: {
          fields: {
            nodes: [{ id: 'F_due', name: stage.side.marker, dataType: 'DATE' }],
          },
        },
      }),
    );
  }
}
