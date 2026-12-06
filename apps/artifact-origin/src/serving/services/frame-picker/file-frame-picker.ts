import { readFileSync } from 'node:fs';

import type { FramePicker } from '#src/serving/services/frame-picker/frame-picker.ts';

const pickerSourceUrl = new URL(
  '../../resources/frame-bridge/picker.js',
  import.meta.url,
);

/** Runs the hand-written picker source inside a function of its own, so it adds nothing to the page's globals. */
export class FileFramePicker implements FramePicker {
  private readonly source = readFileSync(pickerSourceUrl, 'utf8');

  script(props: { nonce: string }): string {
    const config = JSON.stringify({ nonce: props.nonce }).replace(
      /[<\u2028\u2029]/gu,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    return `(function () {\n${this.source}\ndashArtifactPicker(${config});\n})();`;
  }
}
