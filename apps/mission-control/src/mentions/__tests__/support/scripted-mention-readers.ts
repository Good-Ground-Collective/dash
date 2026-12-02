import type {
  GuestMentionQuery,
  GuestMentionReader,
  GuestMentions,
  Mention,
  SiteMentionQuery,
  SiteMentionReader,
  SiteMentions,
} from '@dash/integrations-core';

import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';

/** A GitHub reader that answers the mentions it is given, or fails as told, and notes each read. */
export class ScriptedGithubReader implements GuestMentionReader {
  readonly reads: GuestMentionQuery[] = [];
  mentions: Mention[] = [];
  failure: Error | undefined;

  async read(query: GuestMentionQuery): Promise<GuestMentions> {
    this.reads.push(query);
    if (this.failure !== undefined) {
      throw this.failure;
    }
    return {
      viewerLogin: ada.login,
      mentions: this.mentions,
      truncated: false,
    };
  }
}

/** A Jira reader that answers the mentions it is given, always cut short, and notes each read. */
export class ScriptedJiraReader implements SiteMentionReader {
  readonly reads: SiteMentionQuery[] = [];
  mentions: Mention[] = [];

  async read(query: SiteMentionQuery): Promise<SiteMentions> {
    this.reads.push(query);
    return { mentions: this.mentions, truncated: true };
  }
}
