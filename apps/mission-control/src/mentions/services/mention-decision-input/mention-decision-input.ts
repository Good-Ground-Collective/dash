import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import { mentionRedactions } from '#src/mentions/definitions/mention-redactions/mention-redactions.ts';

const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu;

/** What is sent to the Decisions API about a mention: the text and just enough around it to judge it. */
export class MentionDecisionInput {
  /**
   * A JSON object of the mention's subject (its repository or project and issue title), author,
   * kind, the earlier mention when there is one, and the text, at most 4 kB.
   * Fenced code, diff lines and anything that looks like a secret are taken out first, and the
   * text, the part that can be long, is cut to whatever room is left.
   */
  static of(props: {
    mention: Pick<StoredMention, 'subject' | 'author' | 'kind' | 'text'>;
    /** The latest earlier stored mention of the same person on the same subject, which is not necessarily the previous comment in the thread: comments that did not name the person are not stored. */
    earlierMention: string | null;
  }): string {
    const { mention } = props;
    const fixed = {
      subject: MentionDecisionInput.clipped(
        MentionDecisionInput.prepared(mention.subject),
        mentionClassificationLimits.maxSubjectCharacters,
      ),
      author: MentionDecisionInput.clipped(
        mention.author.name,
        mentionClassificationLimits.maxAuthorCharacters,
      ),
      kind: mention.kind,
      earlierMention:
        props.earlierMention === null
          ? null
          : MentionDecisionInput.cutToBytes(
              MentionDecisionInput.prepared(props.earlierMention),
              mentionClassificationLimits.maxEarlierMentionBytes,
            ),
    };
    const text = Array.from(MentionDecisionInput.prepared(mention.text));

    let fitting = 0;
    let tooLong = text.length + 1;
    while (fitting + 1 < tooLong) {
      const middle = Math.floor((fitting + tooLong) / 2);
      if (
        MentionDecisionInput.bytes(
          MentionDecisionInput.json({ ...fixed, text: text.slice(0, middle) }),
        ) <= mentionClassificationLimits.maxInputBytes
      ) {
        fitting = middle;
      } else {
        tooLong = middle;
      }
    }
    return MentionDecisionInput.json({
      ...fixed,
      text: text.slice(0, fitting),
    });
  }

  /** The text without fenced code, diff lines, secrets or control characters, tidied. */
  static prepared(text: string): string {
    let cleaned = text
      .replaceAll(mentionRedactions.fencedCode, '\n[code omitted]\n')
      .replaceAll(mentionRedactions.diffLines, '');
    for (const secret of mentionRedactions.secrets) {
      cleaned = cleaned.replaceAll(secret, '[redacted]');
    }
    return cleaned
      .replaceAll(controlCharacters, '')
      .replaceAll(/\n{3,}/gu, '\n\n')
      .trim();
  }

  private static json(parts: {
    subject: string;
    author: string;
    kind: string;
    earlierMention: string | null;
    text: string | string[];
  }): string {
    return JSON.stringify({
      ...parts,
      text: Array.isArray(parts.text) ? parts.text.join('') : parts.text,
    });
  }

  private static clipped(text: string, characters: number): string {
    return Array.from(text).slice(0, characters).join('');
  }

  private static bytes(text: string): number {
    return Buffer.byteLength(text, 'utf8');
  }

  private static cutToBytes(text: string, limit: number): string {
    const characters = Array.from(text);
    while (
      characters.length > 0 &&
      MentionDecisionInput.bytes(characters.join('')) > limit
    ) {
      characters.length = Math.floor(characters.length * 0.9);
    }
    return characters.join('');
  }
}
