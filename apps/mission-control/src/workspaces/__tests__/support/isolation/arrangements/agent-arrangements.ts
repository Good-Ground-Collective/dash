import { createHash } from 'node:crypto';
import { GithubAnswers } from '#src/workspaces/__tests__/support/isolation/arrangements/github-answers.ts';
import type { CaseStage } from '#src/workspaces/__tests__/support/isolation/cases/contracts/case-stage.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpH1gAAAABJRU5ErkJggg==',
  'base64',
);

/** What the bench, agent and task cases need before the target's own member can succeed. */
export class AgentArrangements {
  static readonly IMAGE = png;
  static readonly IMAGE_SHA = createHash('sha256').update(png).digest('hex');

  /** A bench paired with leave to update harnesses, which has reported one Dash tracks. */
  static async updatableHarness(stage: CaseStage): Promise<void> {
    const principal = stage.side.id(14);
    await stage.run(
      `update service_profile set scopes = '{bench:tasks,bench:harness-update}' where principal_id = '${principal}'`,
    );
    await stage.run(
      `update bench_state set harnesses = '${JSON.stringify({ harnesses: [{ id: 'claude-code', version: '1.0.0' }] })}' where service_profile_id = '${principal}'`,
    );
  }

  /** Ends the running mission and has the bench's daemon report that it runs chats, so a mission can start. */
  static async readyBench(stage: CaseStage): Promise<void> {
    await stage.run(
      `update task set state = 'cancelled' where id = '${stage.side.id(32)}'`,
    );
    await stage.run(
      `update bench_state set info = '${JSON.stringify({ tasks: { chat: true, agents: true } })}' where service_profile_id = '${stage.side.id(10)}'`,
    );
  }

  /** Puts both workspaces' shared epic in one repository, where only the target's has a mission status. */
  static async oneRepository(stage: CaseStage): Promise<void> {
    await stage.run(
      `update objective_epic set url = 'https://github.com/shared-org/store/issues/1' where node_id = 'E_shared'`,
    );
    await stage.run(
      `update mission_status set repository = 'shared-org/store' where session_id = 'session-${stage.side.marker}'`,
    );
    await stage.run(
      `delete from mission_status where session_id <> 'session-${stage.side.marker}'`,
    );
  }

  static async chattingBenches(stage: CaseStage): Promise<void> {
    await stage.run(
      `update bench_state set info = '${JSON.stringify({ tasks: { chat: true, agents: true } })}'`,
    );
  }

  /** Gives the running chat the agent session that published the artifact. */
  static async publishingTask(stage: CaseStage): Promise<void> {
    await stage.run(
      `update task set session_id = 'session-${stage.side.marker}' where id = '${stage.side.id(32)}'`,
    );
  }

  static async githubApp(stage: CaseStage): Promise<void> {
    stage.answering(
      GithubAnswers.at(/api\.github\.com\/app$/, { id: 1, slug: 'app' }),
    );
    stage.answering(
      GithubAnswers.at(/\/app\/installations\/2$/, {
        id: 2,
        app_id: 1,
        suspended_at: null,
        permissions: Object.fromEntries(
          [
            'contents',
            'pull_requests',
            'issues',
            'actions',
            'workflows',
            'discussions',
            'organization_projects',
            'checks',
            'statuses',
            'metadata',
            'members',
          ].map((permission) => [permission, 'write']),
        ),
      }),
    );
    stage.answering(GithubAnswers.installationToken());
  }

  /** Stores an image on the running chat, uploaded as its own member does. */
  static async storedImage(stage: CaseStage): Promise<void> {
    await stage.asMember('PUT /api/tasks/:taskId/images/:sha256', {
      url: `/api/tasks/${stage.side.id(32)}/images/${AgentArrangements.IMAGE_SHA}`,
      payload: png,
      headers: { 'content-type': 'image/png' },
    });
  }

  static async pausedTask(stage: CaseStage): Promise<void> {
    await stage.run(
      `update task set paused_at = now() where id = '${stage.side.id(32)}'`,
    );
  }
}
