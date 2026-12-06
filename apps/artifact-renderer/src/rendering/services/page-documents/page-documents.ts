/** A document ready for the browser, with whether it holds diagrams that are drawn after it loads. */
export interface PageDocument {
  html: string;
  drawsDiagrams: boolean;
}

export interface PageDocuments {
  /** The document to load for a variant: HTML as the agent wrote it, Markdown and Mermaid inside the page the artifact origin would serve them in. */
  of(props: {
    content: Uint8Array;
    mediaType: string;
    width: number;
  }): PageDocument;
}
