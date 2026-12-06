import { Parser } from 'htmlparser2';

import { ElementReading } from '#src/artifacts/services/artifact-validation/element-reading.ts';
import { InlineFrameBudget } from '#src/artifacts/services/artifact-validation/inline-frame-budget.ts';
import { MarkupReadError } from '#src/artifacts/services/artifact-validation/markup-read-error.ts';
import type { MarkupFindings } from '#src/artifacts/services/artifact-validation/markup-findings.ts';

/** Reads HTML with the HTML tokenizer, never running it, and reports what a browser could load or run from it. */
export class HtmlMarkupScan {
  /** The deepest element nesting read; Chrome's HTML tree builder stops nesting elements deeper than this. */
  static readonly MAX_DEPTH = 512;

  /** `frames` is shared with the document this one is framed in, if any, so every frame of an upload draws on the one budget. */
  static scan(
    markup: string,
    frames = new InlineFrameBudget({ documentLength: markup.length }),
  ): MarkupFindings {
    const findings = ElementReading.emptyFindings();
    const openStyles: string[] = [];
    let depth = 0;
    const parser = new Parser({
      onopentag: (name, attributes) => {
        depth += 1;
        if (depth > HtmlMarkupScan.MAX_DEPTH) {
          throw new MarkupReadError(
            `it nests elements more than ${HtmlMarkupScan.MAX_DEPTH} deep`,
          );
        }
        const entries = Object.entries(attributes);
        if (ElementReading.localName(name) === 'style') {
          openStyles.push('');
        }
        ElementReading.read({
          name,
          attributes: entries,
          findings,
          html: true,
        });
        for (const [attribute, value] of entries) {
          if (attribute === 'srcdoc') {
            HtmlMarkupScan.readInlineFrame({ srcdoc: value, findings, frames });
          }
        }
      },
      ontext: (text) => {
        if (openStyles.length > 0) {
          openStyles[openStyles.length - 1] += text;
        }
      },
      onclosetag: (name) => {
        depth -= 1;
        if (ElementReading.localName(name) === 'style') {
          ElementReading.readStylesheet(openStyles.pop() ?? '', findings);
        }
      },
    });
    try {
      parser.write(markup);
      parser.end();
    } catch (error) {
      if (!(error instanceof MarkupReadError)) {
        throw error;
      }
      findings.unreadable = error.message;
    }
    return findings;
  }

  /** Folds in what an inline frame's document, which is always HTML, does. Its viewport meta does not count for the document around it. */
  static readInlineFrame(props: {
    srcdoc: string;
    findings: MarkupFindings;
    frames: InlineFrameBudget;
  }): void {
    const { srcdoc, findings, frames } = props;
    const nested = frames.readFrame(srcdoc, () =>
      HtmlMarkupScan.scan(srcdoc, frames),
    );

    findings.unreadable ??= nested.unreadable;
    findings.scripts ||= nested.scripts;
    findings.refresh ||= nested.refresh;
    findings.base ||= nested.base;
    ElementReading.addExternal(findings, nested.externalReferences, true);
  }
}
