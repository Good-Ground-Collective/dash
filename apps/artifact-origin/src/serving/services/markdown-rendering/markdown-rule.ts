import type { MarkdownIt } from 'markdown-it';

/** One change to how Dash converts Markdown, installed on the converter before it renders anything. */
export interface MarkdownRule {
  install(converter: MarkdownIt): void;
}
