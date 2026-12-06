/** Markdown after conversion: the HTML, and whether any fenced `mermaid` block in it is waiting to be drawn. */
export interface RenderedMarkdown {
  html: string;
  hasDiagrams: boolean;
}
