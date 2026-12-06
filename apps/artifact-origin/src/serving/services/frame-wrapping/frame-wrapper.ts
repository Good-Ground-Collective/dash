import type { FrameQuery } from '#src/serving/contracts/frame-request.ts';

/** Puts an artifact variant into the document Dash frames: the kit and the bridge first, then the content, on an `<html>` that carries the theme and mode. Markdown and Mermaid variants have no document of their own, so Dash writes one around them. */
export interface FrameWrapper {
  /** The variant's own HTML document, with the kit and the bridge at the top of its `<head>`. */
  html(props: { html: string; frame: FrameQuery }): string;
  /** A page that shows the Markdown as a document in the kit's prose styles, with any fenced `mermaid` block drawn as a diagram. Raw HTML in the Markdown stays text. */
  markdown(props: { markdown: string; frame: FrameQuery }): string;
  /** A page that draws the Mermaid diagram in the frame's theme and mode. */
  mermaid(props: { diagram: string; frame: FrameQuery }): string;
  /** A minimal page that shows the image at its natural size. */
  image(props: {
    bytes: Uint8Array;
    mediaType: string;
    frame: FrameQuery;
  }): string;
}
