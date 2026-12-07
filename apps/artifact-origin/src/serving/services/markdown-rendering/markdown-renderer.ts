import type { RenderedMarkdown } from '#src/serving/services/markdown-rendering/rendered-markdown.ts';

/** Turns an agent's Markdown into the HTML a frame shows, for text that is never trusted. */
export interface MarkdownRenderer {
  /** The document as HTML. Raw HTML in the Markdown stays literal text, and a link that is not safe to follow stays text rather than becoming one. With `sourceLines`, each block carries `data-source-lines="start-end"`, its 1-based inclusive lines in the Markdown. */
  render(props: { markdown: string; sourceLines?: boolean }): RenderedMarkdown;
}
