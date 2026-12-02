import type { WebhookPayload } from '@dash/integrations-core';

const repository = { full_name: 'acme-widgets/storefront' };
const subject = { number: 3, title: 'Fix the cart' };
const grace = { login: 'grace-example', type: 'User' };
const url = 'https://github.com/acme-widgets/storefront/issues/3';

/** The webhook bodies GitHub sends for the invented repository `acme-widgets/storefront`. */
export class MentionPayloads {
  static issueComment(props: {
    body: string | null;
    user?: { login: string; type: string };
  }): WebhookPayload {
    return {
      repository,
      issue: subject,
      comment: {
        node_id: 'IC_comment',
        html_url: `${url}#issuecomment-1`,
        user: props.user ?? grace,
        body: props.body,
        created_at: '2026-12-01T09:00:00Z',
      },
    };
  }

  static reviewComment(): WebhookPayload {
    return {
      repository,
      pull_request: subject,
      comment: {
        node_id: 'PRRC_comment',
        html_url: `${url}#discussion_r1`,
        user: grace,
        body: '@ada-example is this intended?',
        created_at: '2026-12-01T09:00:00Z',
      },
    };
  }

  static review(): WebhookPayload {
    return {
      repository,
      pull_request: subject,
      review: {
        node_id: 'PRR_review',
        html_url: `${url}#pullrequestreview-1`,
        user: grace,
        body: 'Looks good, @ada-example to approve',
        submitted_at: '2026-12-01T09:00:00Z',
      },
    };
  }

  static issue(): WebhookPayload {
    return {
      repository,
      issue: {
        ...subject,
        node_id: 'I_issue',
        html_url: url,
        user: grace,
        body: 'Needs @ada-example',
        created_at: '2026-12-01T09:00:00Z',
        updated_at: '2026-12-01T09:00:00Z',
      },
    };
  }

  static pullRequest(): WebhookPayload {
    return {
      repository,
      pull_request: {
        ...subject,
        node_id: 'PR_pull',
        html_url: url,
        user: grace,
        body: 'Pairing with @ada-example',
        created_at: '2026-12-01T09:00:00Z',
        updated_at: '2026-12-01T09:00:00Z',
      },
    };
  }

  static reviewRequested(reviewer: string | null): WebhookPayload {
    const requested =
      reviewer === null
        ? { requested_team: { slug: 'storefront-reviewers' } }
        : { requested_reviewer: { login: reviewer } };
    return { ...MentionPayloads.pullRequest(), ...requested };
  }
}
