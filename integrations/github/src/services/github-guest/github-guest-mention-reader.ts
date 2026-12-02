import type {
  GuestMentionQuery,
  GuestMentionReader,
  GuestMentions,
  Mention,
  MentionAuthor,
  MentionKind,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubMentionCommentsSchema,
  githubMentionReviewsSchema,
  githubMentionSearchSchema,
  type GithubMentionSearchItem,
} from '#src/contracts/github-mentions/github-mention-response.ts';
import { githubGuestUserSchema } from '#src/contracts/github-guest/github-guest-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import type { GithubGuestRoute } from '#src/services/github-guest/github-guest-transport.ts';
import { GithubMentionRecord } from '#src/services/github-mentions/github-mention-record.ts';

/** The most issues and pull requests one read looks at, newest update first. */
const searchPageSize = 50;

/** The most comments one read takes from one issue or pull request. */
const commentPageSize = 100;

const githubGuestMentionReaderPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

type RouteParameters = Record<string, string | number>;

/** What one page of an item's comments or reviews wrote. */
interface WrittenPage {
  written: {
    nodeId: string;
    url: string;
    kind: MentionKind;
    author: MentionAuthor;
    body: string | null;
    createdAt: string;
  }[];
}

/**
 * The text in one organization that names a person, read with their fine-grained token and
 * nothing else. It searches `mentions:@me` for the issues and pull requests that name them,
 * then reads the body, comments and reviews of each one updated since the read's start, and
 * keeps the pieces whose text names the person. Every read is a GET, and conditional, so what
 * GitHub says has not changed costs none of the token's rate limit. The search names only the
 * day of `since`, so its answer stays the same between reads and can be remembered.
 */
export class GithubGuestMentionReader implements GuestMentionReader {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestMentionReaderPropsSchema>) {
    this.reads = githubGuestMentionReaderPropsSchema.parse(props).reads;
  }

  async read(query: GuestMentionQuery): Promise<GuestMentions> {
    const viewer = await this.get({
      query,
      route: 'GET /user',
      schema: githubGuestUserSchema,
    });
    const search = await this.get({
      query,
      route: 'GET /search/issues',
      parameters: {
        q: `mentions:@me archived:false org:${query.organization} updated:>=${query.since.slice(0, 10)}`,
        sort: 'updated',
        order: 'desc',
        per_page: searchPageSize,
      },
      schema: githubMentionSearchSchema,
    });

    const written: Mention[] = [];
    let truncated = search.totalCount > search.items.length;
    for (const item of search.items.filter(
      ({ updatedAt }) => updatedAt >= query.since,
    )) {
      const read = await this.itemText({ query, item });
      written.push(...read.mentions);
      truncated ||= read.truncated;
    }

    const handle = viewer.login.toLowerCase();
    return {
      viewerLogin: viewer.login,
      mentions: written.filter(
        (mention) =>
          mention.createdAt >= query.since &&
          mention.mentions.some((named) => named.handle === handle),
      ),
      truncated,
    };
  }

  private async itemText(props: {
    query: GuestMentionQuery;
    item: GithubMentionSearchItem;
  }): Promise<{ mentions: Mention[]; truncated: boolean }> {
    const { query, item } = props;
    const subject = `${item.repository}#${String(item.number)} ${item.title}`;
    const description = GithubMentionRecord.from({
      externalId: item.nodeId,
      url: item.url,
      kind: 'description',
      author: item.author,
      body: item.body,
      subject,
      createdAt: item.createdAt,
    });

    const pages: WrittenPage[] = [
      await this.commentsOn({
        query,
        item,
        route: 'GET /repos/{owner}/{repo}/issues/{number}/comments',
      }),
    ];
    if (item.isPullRequest) {
      pages.push(
        await this.commentsOn({
          query,
          item,
          route: 'GET /repos/{owner}/{repo}/pulls/{number}/comments',
        }),
        await this.reviewsOn({ query, item }),
      );
    }

    return {
      mentions: [
        description,
        ...pages.flatMap(({ written }) =>
          written.map((piece) =>
            GithubMentionRecord.from({
              ...piece,
              externalId: piece.nodeId,
              subject,
            }),
          ),
        ),
      ],
      truncated: pages.some(({ written }) => written.length >= commentPageSize),
    };
  }

  private async commentsOn(props: {
    query: GuestMentionQuery;
    item: GithubMentionSearchItem;
    route: GithubGuestRoute;
  }): Promise<WrittenPage> {
    const written = await this.get({
      query: props.query,
      route: props.route,
      parameters: {
        ...GithubGuestMentionReader.parametersOf(props.item),
        since: props.query.since,
      },
      schema: githubMentionCommentsSchema,
    });
    return {
      written: written.map((comment) => ({
        ...comment,
        kind: 'comment' as const,
      })),
    };
  }

  private async reviewsOn(props: {
    query: GuestMentionQuery;
    item: GithubMentionSearchItem;
  }): Promise<WrittenPage> {
    const written = await this.get({
      query: props.query,
      route: 'GET /repos/{owner}/{repo}/pulls/{number}/reviews',
      parameters: GithubGuestMentionReader.parametersOf(props.item),
      schema: githubMentionReviewsSchema,
    });
    return {
      written: written.map((review) => ({
        ...review,
        kind: 'review' as const,
      })),
    };
  }

  private async get<S extends z.ZodType>(props: {
    query: GuestMentionQuery;
    route: GithubGuestRoute;
    parameters?: RouteParameters | undefined;
    schema: S;
  }): Promise<z.output<S>> {
    const { data } = await this.reads.get({
      scope: props.query.connectionId,
      route: props.route,
      parameters: props.parameters,
      token: props.query.token,
      schema: props.schema,
    });
    return data;
  }

  private static parametersOf(item: GithubMentionSearchItem) {
    const [owner = '', repo = ''] = item.repository.split('/');
    return { owner, repo, number: item.number, per_page: commentPageSize };
  }
}
