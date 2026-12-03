import { describe, expect, it } from 'vitest';

import { GithubPullDetailsRecords } from '#src/contracts/github-pull-details/github-pull-details-records.ts';
import { githubPullDetailsNodeSchema } from '#src/contracts/github-pull-details/github-pull-details-response.ts';
import { PullDetailsNodes } from '#src/__tests__/support/pull-details/pull-details-nodes.ts';

describe('GithubPullDetailsRecords', () => {
  it('maps the pull request body and its rendering to the description', () => {
    const node = githubPullDetailsNodeSchema.parse(
      PullDetailsNodes.pullRequest(),
    );

    expect(GithubPullDetailsRecords.details(node).description).toEqual({
      body: 'Fixes the **badge**',
      bodyHtml: '<p>Fixes the <strong>badge</strong></p>',
    });
  });
});
