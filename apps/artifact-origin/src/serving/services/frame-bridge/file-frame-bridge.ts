import { readFileSync } from 'node:fs';

import type { FrameBridge } from '#src/serving/services/frame-bridge/frame-bridge.ts';

const bridgeSourceUrl = new URL(
  '../../resources/frame-bridge/frame-bridge.js',
  import.meta.url,
);

/** Runs the hand-written bridge source inside a function of its own, so it adds nothing to the page's globals but `window.dash`. */
export class FileFrameBridge implements FrameBridge {
  private readonly source = readFileSync(bridgeSourceUrl, 'utf8');

  script(props: { nonce: string }): string {
    const config = JSON.stringify({ nonce: props.nonce }).replace(
      /[<\u2028\u2029]/gu,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    return `(function () {\n${this.source}\ndashArtifactBridge(${config});\n})();`;
  }
}
