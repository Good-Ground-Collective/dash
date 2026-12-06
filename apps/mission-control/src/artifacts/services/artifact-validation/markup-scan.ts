import type { ArtifactMediaType } from '#src/artifacts/contracts/artifact-records.ts';
import { HtmlMarkupScan } from '#src/artifacts/services/artifact-validation/html-markup-scan.ts';
import type { MarkupFindings } from '#src/artifacts/services/artifact-validation/markup-findings.ts';
import { SvgMarkupScan } from '#src/artifacts/services/artifact-validation/svg-markup-scan.ts';

/** Reads a document the way its media type says a browser will: SVG as XML, HTML with the HTML tokenizer. Stylesheets in either are read with a CSS tokenizer. */
export class MarkupScan {
  static scan(
    markup: string,
    mediaType: Extract<ArtifactMediaType, 'text/html' | 'image/svg+xml'>,
  ): MarkupFindings {
    return mediaType === 'image/svg+xml'
      ? SvgMarkupScan.scan(markup)
      : HtmlMarkupScan.scan(markup);
  }
}
