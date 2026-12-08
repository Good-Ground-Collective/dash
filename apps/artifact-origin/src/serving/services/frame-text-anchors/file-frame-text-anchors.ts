import { readFileSync } from 'node:fs';

import type { FrameTextAnchors } from '#src/serving/services/frame-text-anchors/frame-text-anchors.ts';

const anchorsSourceUrl = new URL(
  '../../resources/text-anchors/text-anchors.js',
  import.meta.url,
);

/** Runs the hand-written text anchor source inside a function of its own, so it adds nothing to the page's globals. */
export class FileFrameTextAnchors implements FrameTextAnchors {
  private readonly source = readFileSync(anchorsSourceUrl, 'utf8');

  script(props: { nonce: string }): string {
    const config = JSON.stringify({ nonce: props.nonce }).replace(
      /[<\u2028\u2029]/gu,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    return `(function () {\n${this.source}\ndashArtifactTextAnchors(${config});\n})();`;
  }
}
