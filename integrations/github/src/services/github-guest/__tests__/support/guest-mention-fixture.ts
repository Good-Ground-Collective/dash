import {
  FakeGuestGithub,
  type GuestJson,
} from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestMentionReader } from '#src/services/github-guest/github-guest-mention-reader.ts';
import { GuestMentionPayloads } from '#src/services/github-guest/__tests__/support/guest-mention-payloads.ts';

const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';
export const repoPath = '/repos/acme-widgets/storefront';
export const since = '2026-11-30T00:00:00Z';

export class GuestMentionFixture {
  readonly github = new FakeGuestGithub();
  readonly reader = new GithubGuestMentionReader({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
  });

  constructor(
    props: {
      items?: readonly GuestJson[];
      total?: number;
      search?: (page: number) => GuestJson;
    } = {},
  ) {
    const items = props.items ?? [];
    this.github
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'Ada-Example' } },
      })
      .on({
        method: 'GET',
        path: '/search/issues',
        reply: (call) => ({
          body:
            props.search?.(Number(call.query.get('page'))) ??
            GuestMentionPayloads.search(items, props.total),
        }),
      });
  }

  /** Answers the comments of issue `number` with `comments`. */
  commentsOn(number: number, comments: readonly GuestJson[]): void {
    this.github.on({
      method: 'GET',
      path: `${repoPath}/issues/${String(number)}/comments`,
      reply: { body: [...comments] },
    });
  }

  /** A read from `since`; `updatedFrom` makes it the continuation of a cut-short one. */
  read(props: { updatedFrom?: string } = {}) {
    return this.reader.read({
      ...props,
      connectionId,
      organization: 'acme-widgets',
      token: 'github_pat_acme_widgets_fake',
      since,
    });
  }
}
