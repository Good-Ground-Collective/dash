import { SaxesParser, type SaxesTagNS } from 'saxes';

import { ElementReading } from '#src/artifacts/services/artifact-validation/element-reading.ts';
import { HtmlMarkupScan } from '#src/artifacts/services/artifact-validation/html-markup-scan.ts';
import { InlineFrameBudget } from '#src/artifacts/services/artifact-validation/inline-frame-budget.ts';
import type { MarkupFindings } from '#src/artifacts/services/artifact-validation/markup-findings.ts';
import { MarkupReadError } from '#src/artifacts/services/artifact-validation/markup-read-error.ts';

const stylesheetTarget = /^xml-stylesheet$/i;
const instructionUnreadable =
  'its xml-stylesheet instruction is not well-formed';

/** Reads an SVG document with an XML parser, as a browser reads one, never running it, and reports what a browser could load or run from it. A document that is not well formed XML, or whose DOCTYPE declares entities, is reported as unreadable instead of being read further. An inline frame (`srcdoc`), as on an XHTML `<iframe>` inside `<foreignObject>`, is read as the HTML document it holds. */
export class SvgMarkupScan {
  /** The deepest element nesting read; libxml2, the XML parser of Chrome, refuses SVG nested deeper than this. */
  static readonly MAX_DEPTH = 256;

  static scan(markup: string): MarkupFindings {
    const findings = ElementReading.emptyFindings();
    const openStyles: string[] = [];
    let depth = 0;
    const frames = new InlineFrameBudget({ documentLength: markup.length });
    const parser = new SaxesParser({ xmlns: true });
    const addText = (text: string): void => {
      if (openStyles.length > 0) {
        openStyles[openStyles.length - 1] += text;
      }
    };
    parser.on('opentag', (tag) => {
      depth += 1;
      if (depth > SvgMarkupScan.MAX_DEPTH) {
        throw new MarkupReadError(
          `it nests elements more than ${SvgMarkupScan.MAX_DEPTH} deep`,
        );
      }
      if (tag.local === 'style') {
        openStyles.push('');
      }
      SvgMarkupScan.readElement({ tag, findings, frames });
    });
    parser.on('text', addText);
    parser.on('cdata', addText);
    parser.on('closetag', (tag) => {
      depth -= 1;
      if (tag.local === 'style') {
        ElementReading.readStylesheet(openStyles.pop() ?? '', findings);
      }
    });
    parser.on('processinginstruction', (instruction) => {
      SvgMarkupScan.readInstruction(instruction, findings);
    });
    parser.on('error', (error) => {
      const reason = error.message.split('\n')[0] ?? '';
      throw new MarkupReadError(`it is not well-formed XML (${reason})`);
    });
    parser.on('doctype', (doctype) => {
      if (doctype.includes('[')) {
        throw new MarkupReadError('its DOCTYPE declares entities');
      }
    });

    try {
      parser.write(markup).close();
    } catch (error) {
      if (!(error instanceof MarkupReadError)) {
        throw error;
      }
      findings.unreadable = error.message;
    }
    return findings;
  }

  private static readElement(props: {
    tag: SaxesTagNS;
    findings: MarkupFindings;
    frames: InlineFrameBudget;
  }): void {
    const { tag, findings, frames } = props;
    const attributes = Object.values(tag.attributes).map(
      (attribute) => [attribute.name, attribute.value] as const,
    );
    ElementReading.read({ name: tag.name, attributes, findings, html: false });

    for (const [attribute, value] of attributes) {
      if (attribute === 'srcdoc') {
        HtmlMarkupScan.readInlineFrame({ srcdoc: value, findings, frames });
      }
    }
  }

  /** Collects the stylesheet an `<?xml-stylesheet?>` instruction names, which an SVG document loads. */
  private static readInstruction(
    instruction: { target: string; body: string },
    findings: MarkupFindings,
  ): void {
    if (!stylesheetTarget.test(instruction.target)) {
      return;
    }
    ElementReading.addMarkupUrl(
      findings,
      SvgMarkupScan.pseudoAttributeHref(instruction.body),
    );
  }

  /** The `href` pseudo-attribute of an `<?xml-stylesheet?>` body, read as the attributes of an element so references are decoded and no other pseudo-attribute can hide it. A body that does not parse as attributes makes the document unreadable. */
  private static pseudoAttributeHref(body: string): string {
    let href = '';
    let elements = 0;
    const parser = new SaxesParser();
    parser.on('opentag', (tag) => {
      elements += 1;
      href = tag.attributes['href'] ?? '';
    });
    parser.on('error', (error) => {
      const reason = error.message.split('\n')[0] ?? '';
      throw new MarkupReadError(`${instructionUnreadable} (${reason})`);
    });
    parser.write(`<p ${body}/>`).close();
    if (elements !== 1) {
      throw new MarkupReadError(instructionUnreadable);
    }
    return href;
  }
}
