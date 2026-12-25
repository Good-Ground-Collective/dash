import type { InjectOptions } from 'fastify';

import { ownedId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  headSha,
  reviewKey,
} from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';

export const connectionPath = `/integrations/github/connections/${ownedId}`;
const storedRuleId = '40000000-0000-4000-8000-000000000001';
export const rule = {
  prefix: 'ABC-',
  urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
};

export interface Call {
  name: string;
  request: InjectOptions;
}

export const pullCalls: Call[] = [
  {
    name: 'pull details',
    request: { url: '/integrations/github/pulls/PR_1' },
  },
  {
    name: 'review state',
    request: { url: '/integrations/github/pulls/PR_1/review-state' },
  },
  {
    name: 'review submit',
    request: {
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
      },
    },
  },
];

export const connectionWrites: Call[] = [
  {
    name: 'review bots PUT',
    request: {
      method: 'PUT',
      url: `${connectionPath}/review-bots`,
      payload: { logins: ['acme-review-bot'] },
    },
  },
  {
    name: 'ticket links POST',
    request: {
      method: 'POST',
      url: `${connectionPath}/ticket-links`,
      payload: rule,
    },
  },
  {
    name: 'ticket links DELETE',
    request: {
      method: 'DELETE',
      url: `${connectionPath}/ticket-links/${storedRuleId}`,
    },
  },
];

export const connectionReads: Call[] = [
  {
    name: 'review bots GET',
    request: { url: `${connectionPath}/review-bots` },
  },
  {
    name: 'ticket links GET',
    request: { url: `${connectionPath}/ticket-links` },
  },
];

export const checkJobCall: Call = {
  name: 'check job',
  request: { url: '/integrations/github/check-jobs/11' },
};

export const movedRoutes: Call[] = [
  { name: 'feed', request: { url: '/integrations/github/feed' } },
  ...pullCalls,
  checkJobCall,
  ...connectionReads,
  ...connectionWrites,
];

export const unreachable = [
  ...pullCalls.map((call) => ({ ...call, code: 'PULL_REQUEST_NOT_FOUND' })),
  { ...checkJobCall, code: 'CHECK_JOB_NOT_FOUND' },
  ...[...connectionReads, ...connectionWrites].map((call) => ({
    ...call,
    code: 'CONNECTION_NOT_FOUND',
  })),
];
