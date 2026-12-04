import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsDefaultBranches,
  organization,
  type RepositoryStanding,
} from '#src/services/github-guest/__tests__/support/acme-widgets-default-branches.ts';
import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';

const { coversStorefront } = AcmeWidgetsDefaultBranches;

describe('GithubGuestCheckRecords readable', () => {
  it.each([
    {
      name: 'both reads are readable',
      runs: 'read',
      statuses: 'read',
      unreadable: false,
    },
    {
      name: 'GitHub no longer has the commit',
      runs: 'absent',
      statuses: 'absent',
      unreadable: false,
    },
    {
      name: 'everything is refused',
      runs: 'refused',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are refused beside readable statuses',
      runs: 'refused',
      statuses: 'read',
      unreadable: true,
    },
    {
      name: 'the check runs are absent beside readable statuses',
      runs: 'absent',
      statuses: 'read',
      unreadable: true,
    },
    {
      name: 'the check runs are absent beside refused statuses',
      runs: 'absent',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are readable beside refused statuses',
      runs: 'read',
      statuses: 'refused',
      unreadable: true,
    },
    {
      name: 'the check runs are readable beside absent statuses',
      runs: 'read',
      statuses: 'absent',
      unreadable: false,
    },
  ] as const)(
    'when $name, the checks are unreadable: $unreadable',
    ({ runs, statuses, unreadable }) => {
      expect(GithubGuestCheckRecords.readable({ runs, statuses })).toBe(
        !unreadable,
      );
    },
  );
});

describe('GithubGuestCheckRecords workflow runs on a default branch head', () => {
  const readWorkflows = async (
    workflowRuns: NonNullable<RepositoryStanding['workflowRuns']>,
  ) => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', workflowRuns },
    ]);
    return { acme, activity: await acme.read({ covers: coversStorefront }) };
  };

  it('asks for the runs of the default branch and its head only', async () => {
    const { acme } = await readWorkflows([
      { name: 'ci', number: 1, conclusion: 'success' },
    ]);

    const [call] = acme.github.callsTo({
      method: 'GET',
      path: `/repos/${organization}/storefront/actions/runs`,
    });
    expect(call?.query.get('branch')).toBe('main');
    expect(call?.query.get('head_sha')).toBe(
      AcmeWidgetsDefaultBranches.headOf('storefront'),
    );
  });

  it('does not count a workflow as passed while a newer run of it is still running', async () => {
    const { activity } = await readWorkflows([
      { name: 'ci', number: 8, conclusion: 'success' },
      { name: 'ci', number: 9, conclusion: null },
    ]);

    expect(activity.defaultBranches[0]?.passedWorkflows).toEqual([]);
    expect(activity.failedRuns).toEqual([]);
  });

  it('keeps the failure of one workflow when another workflow of the same name passed with a higher run number', async () => {
    const { activity } = await readWorkflows([
      { name: 'verification', number: 2, conclusion: 'failure', workflowId: 1 },
      {
        name: 'verification',
        number: 200,
        conclusion: 'success',
        workflowId: 2,
      },
    ]);

    expect(activity.failedRuns).toMatchObject([
      { workflowName: 'verification', runNumber: 2, conclusion: 'failure' },
    ]);
    expect(activity.defaultBranches[0]?.passedWorkflows).toEqual([]);
  });

  it('counts a name as passed once the latest run of each workflow of that name passed', async () => {
    const { activity } = await readWorkflows([
      { name: 'verification', number: 2, conclusion: 'failure', workflowId: 1 },
      { name: 'verification', number: 3, conclusion: 'success', workflowId: 1 },
      { name: 'verification', number: 4, conclusion: 'success', workflowId: 2 },
    ]);

    expect(activity.failedRuns).toEqual([]);
    expect(activity.defaultBranches[0]?.passedWorkflows).toEqual([
      'verification',
    ]);
  });
});
