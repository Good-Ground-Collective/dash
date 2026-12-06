import { readFileSync } from 'node:fs';

import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import type {
  KitPreview,
  KitPreviewFile,
} from '#src/serving/services/kit-preview/kit-preview.ts';
import { PostcssKitBuilder } from '#src/serving/services/kit-building/postcss-kit-builder.ts';

const themeNames = ['disciplined.css', 'characters.css'];
const previewNonce = 'preview';

/** The kit built from the web app's theme files and the prose styles, with the bridge under a fixed nonce so the file runs on its own. */
export class StandardKitPreview implements KitPreview {
  files(): KitPreviewFile[] {
    const themeFiles = themeNames.map((name) =>
      readFileSync(
        new URL(
          `../../../../../web/src/lib/theme/themes/${name}`,
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const proseCss = readFileSync(
      new URL('../../resources/prose/prose.css', import.meta.url),
      'utf8',
    );

    return [
      {
        name: 'dash-artifact.css',
        content: new PostcssKitBuilder().build({ themeFiles, proseCss }),
      },
      {
        name: 'dash-artifact-bridge.js',
        content: `${new FileFrameBridge().script({ nonce: previewNonce })}\n`,
      },
    ];
  }
}
