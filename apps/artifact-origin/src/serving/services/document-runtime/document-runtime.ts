/** The script that makes a Markdown or Mermaid page behave: it draws the page's diagrams in the frame's theme and keeps its links from navigating. */
export interface DocumentRuntime {
  /** The body of an inline `<script>`. It never contains `</script`. */
  script(): string;
}
