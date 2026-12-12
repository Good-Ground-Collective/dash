import type { MentionedHandle } from '@dash/integrations-core';
import { z } from 'zod';

/** A node of Atlassian Document Format, reduced to what reading its text needs. */
export interface AdfNode {
  type?: string | undefined;
  text?: string | undefined;
  attrs?:
    | {
        id?: string | undefined;
        text?: string | undefined;
        href?: string | undefined;
        level?: number | undefined;
      }
    | undefined;
  marks?:
    | { type: string; attrs?: { href?: string | undefined } | undefined }[]
    | undefined;
  content?: AdfNode[] | undefined;
}

export const adfNodeSchema: z.ZodType<AdfNode> = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  attrs: z
    .object({
      id: z.string().optional(),
      text: z.string().optional(),
      href: z.string().optional(),
      level: z.number().optional(),
    })
    .loose()
    .optional(),
  marks: z
    .array(
      z.object({
        type: z.string(),
        attrs: z.object({ href: z.string().optional() }).loose().optional(),
      }),
    )
    .optional(),
  get content() {
    return z.array(adfNodeSchema).optional();
  },
});

/** A comment's text as Dash reads it: lines quoted from an earlier message start with `>`, and each person named is listed. */
export interface JiraRichTextRead {
  text: string;
  mentions: MentionedHandle[];
}

/** A mention in text written before documents had mention nodes: `[~accountid:5b10a2844c20165700ede21g]`. */
const accountIdMention = /\[~accountid:([^\]\s]+)\]/gu;

/** Wiki markup for a quoted paragraph. */
const quotedParagraph = /^\s*bq\.\s?/u;

const blocksHoldingInlineText: ReadonlySet<string> = new Set([
  'paragraph',
  'heading',
  'codeBlock',
]);

/**
 * Reads the text of a Jira comment, whether it is a document or older wiki markup, into plain
 * text with quoted lines marked and each named account listed. A document's mention node and
 * an `[~accountid:…]` in any text both count. Quoted text is a document's block quote, or
 * markup's `bq.` paragraphs and `{quote}` blocks.
 */
export class JiraRichText {
  static readDocument(document: AdfNode): JiraRichTextRead {
    const lines: string[] = [];
    const mentions: MentionedHandle[] = [];
    JiraRichText.walk({ node: document, quoted: false, lines, mentions });
    return { text: lines.join('\n'), mentions };
  }

  static readMarkup(markup: string): JiraRichTextRead {
    const lines: string[] = [];
    const mentions: MentionedHandle[] = [];
    let insideQuote = false;

    for (const line of markup.split('\n')) {
      const quoteTags = (line.match(/\{quote\}/gu) ?? []).length;
      const quoted = insideQuote || quoteTags > 0 || quotedParagraph.test(line);
      lines.push(quoted ? `> ${line.replace(quotedParagraph, '')}` : line);
      mentions.push(...JiraRichText.accountIdsIn({ text: line, quoted }));
      if (quoteTags % 2 === 1) {
        insideQuote = !insideQuote;
      }
    }
    return { text: lines.join('\n'), mentions };
  }

  private static walk(props: {
    node: AdfNode;
    quoted: boolean;
    lines: string[];
    mentions: MentionedHandle[];
  }): void {
    const { node, lines, mentions } = props;
    const quoted = props.quoted || node.type === 'blockquote';

    if (node.type !== undefined && blocksHoldingInlineText.has(node.type)) {
      const text = JiraRichText.inline({ node, quoted, mentions });
      for (const line of text.split('\n')) {
        lines.push(quoted ? `> ${line}` : line);
      }
      return;
    }
    if (node.content === undefined) {
      const text = JiraRichText.inline({ node, quoted, mentions });
      if (text !== '') {
        lines.push(quoted ? `> ${text}` : text);
      }
      return;
    }
    for (const child of node.content) {
      JiraRichText.walk({ node: child, quoted, lines, mentions });
    }
  }

  private static inline(props: {
    node: AdfNode;
    quoted: boolean;
    mentions: MentionedHandle[];
  }): string {
    const { node, quoted, mentions } = props;
    if (node.type === 'mention' && node.attrs?.id !== undefined) {
      mentions.push({ handle: node.attrs.id, quoted });
      return node.attrs.text ?? `@${node.attrs.id}`;
    }
    if (node.type === 'hardBreak') {
      return '\n';
    }
    if (node.text !== undefined) {
      mentions.push(...JiraRichText.accountIdsIn({ text: node.text, quoted }));
      return node.text;
    }
    return (node.content ?? [])
      .map((child) => JiraRichText.inline({ node: child, quoted, mentions }))
      .join('');
  }

  private static accountIdsIn(props: {
    text: string;
    quoted: boolean;
  }): MentionedHandle[] {
    return [...props.text.matchAll(accountIdMention)].flatMap(([, id]) =>
      id === undefined ? [] : [{ handle: id, quoted: props.quoted }],
    );
  }
}

/** A comment's body, which Jira sends as a document or, for older text, as wiki markup. */
export const jiraRichTextSchema = z.union([
  z.string().transform(JiraRichText.readMarkup),
  adfNodeSchema.transform(JiraRichText.readDocument),
]);
