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

/** Issues and pull requests in one page of the search. */
const searchPageSize = 50;

/** The most pages of the search one read looks at, so one read is bounded however much matched. */
const maxSearchPages = 5;

/** Comments, review comments or reviews in one page. */
const commentPageSize = 100;

/** The most pages taken of one kind of text on one issue or pull request. */
const maxCommentPages = 5;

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
 * GitHub says has not changed costs none of the token's rate limit. The search and the
 * comment reads name only the day of `since`, so their answers stay the same between reads and
 * can be remembered. The search is read oldest update first, a few pages deep; when more
 * matched than that, the read says where the next one should start, so the rest is reached in
 * turn and never skipped. A read that continues one cut short searches from `updatedFrom`, to
 * the second, which is how it moves past a page that ended within the day of `since`, while
 * `since` still decides which comments are kept.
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
    const searchFrom = query.updatedFrom ?? query.since;
    const search = await this.search(query);

    const written: Mention[] = [];
    for (const item of search.items.filter(
      ({ updatedAt }) => updatedAt >= searchFrom,
    )) {
      const read = await this.itemText({ query, item });
      written.push(...read);
    }

    const handle = viewer.login.toLowerCase();
    const last = search.items.at(-1);
    return {
      viewerLogin: viewer.login,
      mentions: written.filter(
        (mention) =>
          mention.createdAt >= query.since &&
          mention.mentions.some((named) => named.handle === handle),
      ),
      truncated: search.truncated,
      resumeFrom:
        search.truncated && last !== undefined ? last.updatedAt : null,
    };
  }

  private async search(query: GuestMentionQuery): Promise<{
    items: GithubMentionSearchItem[];
    truncated: boolean;
  }> {
    const items: GithubMentionSearchItem[] = [];
    for (let page = 1; page <= maxSearchPages; page += 1) {
      const read = await this.get({
        query,
        route: 'GET /search/issues',
        parameters: {
          q: `mentions:@me archived:false org:${query.organization} updated:>=${GithubGuestMentionReader.searchedFrom(query)}`,
          sort: 'updated',
          order: 'asc',
          per_page: searchPageSize,
          page,
        },
        schema: githubMentionSearchSchema,
      });
      items.push(...read.items);
      if (
        items.length >= read.totalCount ||
        read.items.length < searchPageSize
      ) {
        return { items, truncated: false };
      }
    }
    return { items, truncated: true };
  }

  private async itemText(props: {
    query: GuestMentionQuery;
    item: GithubMentionSearchItem;
  }): Promise<Mention[]> {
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

    return [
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
    ];
  }

  private async commentsOn(props: {
    query: GuestMentionQuery;
    item: GithubMentionSearchItem;
    route: GithubGuestRoute;
  }): Promise<WrittenPage> {
    const written = await this.pagesOf({
      query: props.query,
      route: props.route,
      parameters: {
        ...GithubGuestMentionReader.parametersOf(props.item),
        since: `${props.query.since.slice(0, 10)}T00:00:00Z`,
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
    const written = await this.pagesOf({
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

  /** Follows a list's pages while they come back full, up to `maxCommentPages`. */
  private async pagesOf<T>(props: {
    query: GuestMentionQuery;
    route: GithubGuestRoute;
    parameters: RouteParameters;
    schema: z.ZodType<T[]>;
  }): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; page <= maxCommentPages; page += 1) {
      const read = await this.get({
        ...props,
        parameters: { ...props.parameters, page },
      });
      all.push(...read);
      if (read.length < commentPageSize) {
        break;
      }
    }
    return all;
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

  /** The day of `since` for a first read, so the answer repeats and can be remembered; the second of `updatedFrom` for a continued one. */
  private static searchedFrom(query: GuestMentionQuery): string {
    return query.updatedFrom === undefined
      ? query.since.slice(0, 10)
      : `${query.updatedFrom.slice(0, 19)}Z`;
  }

  private static parametersOf(item: GithubMentionSearchItem) {
    const [owner = '', repo = ''] = item.repository.split('/');
    return { owner, repo, number: item.number, per_page: commentPageSize };
  }
}
