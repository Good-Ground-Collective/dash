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

/** How a read that was cut short says where the next one starts. */
export interface ScriptedCutOff {
  truncated: boolean;
  resumeFrom: string | null;
}

/** A GitHub reader that answers the mentions it is given, or fails as told, and notes each read. `answer` replaces its fixed reply, to answer each read as the moment it starts from calls for. */
export class ScriptedGithubReader implements GuestMentionReader {
  readonly reads: GuestMentionQuery[] = [];
  mentions: Mention[] = [];
  failure: Error | undefined;
  answer:
    | ((query: GuestMentionQuery) => { mentions: Mention[] } & ScriptedCutOff)
    | undefined;

  async read(query: GuestMentionQuery): Promise<GuestMentions> {
    this.reads.push(query);
    if (this.failure !== undefined) {
      throw this.failure;
    }
    return {
      viewerLogin: ada.login,
      ...(this.answer?.(query) ?? {
        mentions: this.mentions,
        truncated: false,
        resumeFrom: null,
      }),
    };
  }
}

/** A Jira reader that answers the mentions it is given, cut short without saying where it stopped, and notes each read. `answer` replaces its fixed reply, to answer each read as the moment it starts from calls for. */
export class ScriptedJiraReader implements SiteMentionReader {
  readonly reads: SiteMentionQuery[] = [];
  mentions: Mention[] = [];
  answer:
    | ((query: SiteMentionQuery) => { mentions: Mention[] } & ScriptedCutOff)
    | undefined;

  async read(query: SiteMentionQuery): Promise<SiteMentions> {
    this.reads.push(query);
    return (
      this.answer?.(query) ?? {
        mentions: this.mentions,
        truncated: true,
        resumeFrom: null,
      }
    );
  }
}
