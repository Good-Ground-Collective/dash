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
    const config = JSON.stringify({ nonce: props.nonce })
      .replaceAll('<', String.raw`<`)
      .replaceAll(' ', String.raw` `)
      .replaceAll(' ', String.raw` `);
    return `(function () {\n${this.source}\ndashArtifactBridge(${config});\n})();`;
  }
}
