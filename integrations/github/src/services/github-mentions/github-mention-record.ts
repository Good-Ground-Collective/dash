import type {
  Mention,
  MentionAuthor,
  MentionedHandle,
  MentionKind,
} from '@dash/integrations-core';

/** A login: up to 39 letters, digits and single hyphens, not starting or ending with a hyphen. Not an email, a path or a team (`@org/team`). */
const loginMention =
  /(?<![\w@/`.-])@([a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38})(?![\w/-])/giu;

const quotedLine = /^\s{0,3}>/u;

/** What it takes to read one piece of GitHub text as a record of who it names. */
export interface GithubMentionSource {
  externalId: string;
  url: string;
  kind: MentionKind;
  author: MentionAuthor;
  body: string | null;
  subject: string;
  createdAt: string;
}

/** Builds the provider-neutral record of a comment, review or body, finding each login it names and whether it is named in quoted text. */
export class GithubMentionRecord {
  static from(source: GithubMentionSource): Mention {
    const text = source.body ?? '';
    return {
      provider: 'github',
      externalId: source.externalId,
      url: source.url,
      kind: source.kind,
      author: source.author,
      text,
      mentions: GithubMentionRecord.mentionsIn(text),
      subject: source.subject,
      createdAt: source.createdAt,
    };
  }

  /** Each login with each way it is named, in the order the text first names it, lowercased because GitHub compares logins without regard to case. */
  static mentionsIn(text: string): MentionedHandle[] {
    const found = new Map<string, MentionedHandle>();
    for (const line of text.split('\n')) {
      const quoted = quotedLine.test(line);
      for (const [, login] of line.matchAll(loginMention)) {
        if (login === undefined) {
          continue;
        }
        const handle = login.toLowerCase();
        found.set(`${handle}:${String(quoted)}`, { handle, quoted });
      }
    }
    return [...found.values()];
  }
}
