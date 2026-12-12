import { JiraCodeSpan } from '#src/contracts/jira-rich-text/jira-code-span.ts';
import { JiraMarkdownLimit } from '#src/contracts/jira-rich-text/jira-markdown-limit.ts';
import type { AdfNode } from '#src/contracts/jira-rich-text/jira-rich-text.ts';

const maxDescriptionLength = 20_000;

/**
 * Converts a Jira document to the Markdown subset the question card renders: paragraphs,
 * `-` bullets, `*em*`, `**strong**`, inline `code` and `[text](url)`. A heading becomes a
 * strong paragraph, an ordered list item a `1. ` line, a code block one inline-code line per
 * source line, and any other node contributes its text. The result is cut at 20,000 characters, at a block or line boundary where one fits, and never inside a delimiter, link or surrogate pair.
 */
export class JiraMarkdown {
  /** Null when the document holds no text. */
  static fromDocument(document: AdfNode | null | undefined): string | null {
    if (document === null || document === undefined) {
      return null;
    }
    const text = JiraMarkdownLimit.cut({
      blocks: JiraMarkdown.blocks(document),
      limit: maxDescriptionLength,
    }).trim();
    return text === '' ? null : text;
  }

  private static blocks(node: AdfNode): string[] {
    if (node.type === 'paragraph') {
      return JiraMarkdown.nonEmpty([JiraMarkdown.inline(node)]);
    }
    if (node.type === 'heading') {
      return JiraMarkdown.heading(node);
    }
    if (node.type === 'bulletList') {
      return JiraMarkdown.list({ node, marker: '-' });
    }
    if (node.type === 'orderedList') {
      return JiraMarkdown.list({ node, marker: '1.' });
    }
    if (node.type === 'codeBlock') {
      return JiraMarkdown.codeBlock(node);
    }
    return JiraMarkdown.children(node);
  }

  private static children(node: AdfNode): string[] {
    if (node.content === undefined) {
      return JiraMarkdown.nonEmpty([JiraMarkdown.inline(node)]);
    }
    return node.content.flatMap((child) => JiraMarkdown.blocks(child));
  }

  private static heading(node: AdfNode): string[] {
    const text = JiraMarkdown.inline(node).trim();
    return text === '' ? [] : [`**${text}**`];
  }

  private static codeBlock(node: AdfNode): string[] {
    const lines = JiraMarkdown.inline(node)
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JiraCodeSpan.of(line));
    return lines.length === 0 ? [] : [lines.join('\n')];
  }

  private static list(props: { node: AdfNode; marker: string }): string[] {
    const lines = (props.node.content ?? []).flatMap((item) => {
      const [first = '', ...rest] = JiraMarkdown.children(item).flatMap(
        (block) => block.split('\n'),
      );
      return [`${props.marker} ${first}`, ...rest.map((line) => `  ${line}`)];
    });
    return lines.length === 0 ? [] : [lines.join('\n')];
  }

  private static inline(node: AdfNode): string {
    if (node.type === 'hardBreak') {
      return '\n';
    }
    if (node.type === 'mention') {
      return node.attrs?.text ?? '';
    }
    if (node.text !== undefined) {
      return JiraMarkdown.marked(node);
    }
    return (node.content ?? [])
      .map((child) => JiraMarkdown.inline(child))
      .join('');
  }

  private static marked(node: AdfNode): string {
    const raw = node.text ?? '';
    const trimmed = raw.trim();
    if (trimmed === '') {
      return raw;
    }
    const start = raw.indexOf(trimmed);
    const before = raw.slice(0, start);
    const after = raw.slice(start + trimmed.length);

    const marks = new Set((node.marks ?? []).map(({ type }) => type));
    const href = node.marks?.find(({ type }) => type === 'link')?.attrs?.href;

    const marked =
      href === undefined
        ? JiraMarkdown.delimited({ text: trimmed, marks })
        : `[${trimmed}](${JiraMarkdown.safeHref(href)})`;
    return `${before}${marked}${after}`;
  }

  private static delimited(props: {
    text: string;
    marks: ReadonlySet<string>;
  }): string {
    const { text, marks } = props;
    const coded = marks.has('code') ? JiraCodeSpan.of(text) : text;
    if (marks.has('strong') && marks.has('em')) {
      return `**_${coded}_**`;
    }
    if (marks.has('strong')) {
      return `**${coded}**`;
    }
    return marks.has('em') ? `*${coded}*` : coded;
  }

  private static safeHref(href: string): string {
    return href
      .replace(/\s/gu, (space) => encodeURIComponent(space))
      .replaceAll('(', '%28')
      .replaceAll(')', '%29');
  }

  private static nonEmpty(blocks: readonly string[]): string[] {
    return blocks.map((block) => block.trim()).filter((block) => block !== '');
  }
}
