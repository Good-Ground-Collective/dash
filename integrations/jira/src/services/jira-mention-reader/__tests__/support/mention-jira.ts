import type { SiteMentionQuery } from '@dash/integrations-core';
import { vi } from 'vitest';
import { z } from 'zod';

import { HttpJiraMentionReader } from '#src/services/jira-mention-reader/jira-mention-reader.ts';

const sentSearchSchema = z.object({
  nextPageToken: z.string().default('page-0'),
});

export type JiraJson =
  | string
  | number
  | boolean
  | null
  | readonly JiraJson[]
  | { readonly [key: string]: JiraJson };

type Person = {
  accountId: string;
  displayName: string;
  accountType: string;
};

const grace: Person = {
  accountId: 'acct-grace',
  displayName: 'Grace Example',
  accountType: 'atlassian',
};

/** Jira's answers for the invented site `example.atlassian.net`. */
export class MentionJira {
  /** A fetch that answers the search with `search`, and any other request with `comments`. */
  static answering(search: JiraJson, comments: JiraJson = { comments: [] }) {
    return vi.fn<typeof fetch>(async (input) =>
      Response.json(String(input).includes('/search/jql') ? search : comments),
    );
  }

  /** A fetch that answers each search page in turn, a page's `nextPageToken` being its place in `pages`, and any other request with no comments. */
  static answeringPages(pages: readonly JiraJson[]) {
    return vi.fn<typeof fetch>(async (input, init) => {
      if (!String(input).includes('/search/jql')) {
        return Response.json({ comments: [] });
      }
      const sent = sentSearchSchema.parse(JSON.parse(String(init?.body)));
      const token = Number(sent.nextPageToken.replace('page-', ''));
      return Response.json(pages[token] ?? { issues: [], isLast: true });
    });
  }

  /** Six search pages of one issue each, every page naming a next one. */
  static unendingPages(props: {
    firstIssue: number;
    updatedAt: (page: number) => string;
  }) {
    return MentionJira.answeringPages(
      [0, 1, 2, 3, 4, 5].map((page) => ({
        issues: [
          MentionJira.issue({
            key: `DL-${String(props.firstIssue + page)}`,
            comments: [],
            updated: props.updatedAt(page),
          }),
        ],
        isLast: false,
        nextPageToken: `page-${String(page + 1)}`,
      })),
    );
  }

  static replying(response: Response) {
    return vi.fn<typeof fetch>(async () => response);
  }

  static read(fetcher: typeof fetch, query: SiteMentionQuery) {
    return new HttpJiraMentionReader({ fetch: fetcher }).read(query);
  }

  static issue(props: {
    key: string;
    comments: readonly JiraJson[];
    commentTotal?: number;
    updated?: string;
  }) {
    return {
      id: props.key.replace(/\D/gu, ''),
      key: props.key,
      fields: {
        summary: `Synthetic task ${props.key}`,
        updated: props.updated ?? '2026-12-01T11:50:00.000+0000',
        comment: {
          comments: props.comments,
          total: props.commentTotal ?? props.comments.length,
        },
      },
    };
  }

  static comment(props: {
    id: string;
    createdAt: string;
    mentions: string[];
    author?: Person;
  }) {
    return {
      id: props.id,
      author: props.author ?? grace,
      created: props.createdAt,
      body: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: props.mentions.flatMap((id) => [
              { type: 'mention', attrs: { id, text: `@${id}` } },
              { type: 'text', text: ' ' },
            ]),
          },
        ],
      },
    };
  }
}
