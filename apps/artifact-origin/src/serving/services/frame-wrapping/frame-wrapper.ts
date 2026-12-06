import type { FrameQuery } from '#src/serving/contracts/frame-request.ts';

/** Puts an artifact variant into the document Dash frames: the kit and the bridge first, then the content, on an `<html>` that carries the theme and mode. */
export interface FrameWrapper {
  /** The variant's own HTML document, with the kit and the bridge at the top of its `<head>`. */
  html(props: { html: string; frame: FrameQuery }): string;
  /** A minimal page that shows the image at its natural size. */
  image(props: {
    bytes: Uint8Array;
    mediaType: string;
    frame: FrameQuery;
  }): string;
}
