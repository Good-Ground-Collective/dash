import { readFileSync } from 'node:fs';

import type { DocumentRuntime } from '#src/serving/services/document-runtime/document-runtime.ts';

const runtimeSourceUrl = new URL(
  '../../resources/document-runtime/document-runtime.js',
  import.meta.url,
);

/** Runs the hand-written runtime source inside a function of its own, so it adds nothing to the page's globals. */
export class FileDocumentRuntime implements DocumentRuntime {
  private readonly source = readFileSync(runtimeSourceUrl, 'utf8');

  script(): string {
    return `(function () {\n${this.source}\ndashArtifactDocument();\n})();`;
  }
}
