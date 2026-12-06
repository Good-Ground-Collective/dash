import { Parser } from 'htmlparser2';

import { ExternalReferences } from '#src/artifacts/services/artifact-validation/external-references.ts';

/** What reading a document's markup found. */
export interface MarkupFindings {
  viewport: boolean;
  base: boolean;
  refresh: boolean;
  scripts: boolean;
  externalReferences: string[];
}

const urlAttributes = ['src', 'poster', 'background'] as const;
const navigationElements = ['a', 'area'];
const animationElements = ['set', 'animate'];
const animatedValueAttributes = ['to', 'from', 'by', 'values'] as const;
const stylesheetInstruction = /^\?xml-stylesheet\b/i;
const instructionHref = /\bhref\s*=\s*(["'])(.*?)\1/is;

/** Reads HTML or SVG with a tolerant tokenizer, never running it, and reports what a browser could load or run from it. */
export class MarkupScan {
  static scan(markup: string): MarkupFindings {
    const findings: MarkupFindings = {
      viewport: false,
      base: false,
      refresh: false,
      scripts: false,
      externalReferences: [],
    };
    const openStyles: string[] = [];
    const parser = new Parser({
      onopentag: (name, attributes) => {
        if (MarkupScan.localName(name) === 'style') {
          openStyles.push(name);
        }
        MarkupScan.readElement({ name, attributes, findings });
      },
      onclosetag: (name) => {
        if (MarkupScan.localName(name) === 'style') {
          openStyles.pop();
        }
      },
      onprocessinginstruction: (_name, data) => {
        MarkupScan.readInstruction(data, findings);
      },
      oncomment: (data) => {
        MarkupScan.readInstruction(data, findings);
      },
      ontext: (text) => {
        if (openStyles.length > 0) {
          MarkupScan.addExternal(findings, ExternalReferences.inCss(text));
        }
      },
    });
    parser.write(markup);
    parser.end();
    return findings;
  }

  /** Collects the stylesheet an `<?xml-stylesheet?>` instruction names, which an SVG document loads. The tokenizer reads one as a comment outside XML mode, so both arrive here. */
  private static readInstruction(data: string, findings: MarkupFindings): void {
    if (stylesheetInstruction.test(data)) {
      MarkupScan.addMarkupUrl(findings, instructionHref.exec(data)?.[2] ?? '');
    }
  }

  private static localName(name: string): string {
    return name.slice(name.lastIndexOf(':') + 1);
  }

  private static readElement(props: {
    name: string;
    attributes: Record<string, string>;
    findings: MarkupFindings;
  }): void {
    const { name, attributes, findings } = props;
    const local = MarkupScan.localName(name);
    if (name === 'base') {
      findings.base = true;
    }
    if (local === 'script') {
      findings.scripts = true;
    }
    if (animationElements.includes(local)) {
      MarkupScan.readAnimation({ attributes, findings });
    }
    if (name === 'meta') {
      const metaName = attributes['name']?.trim().toLowerCase();
      const equivalent = attributes['http-equiv']?.trim().toLowerCase();
      findings.viewport ||= metaName === 'viewport';
      findings.refresh ||= equivalent === 'refresh';
    }

    for (const [attribute, value] of Object.entries(attributes)) {
      if (attribute.startsWith('on')) {
        findings.scripts = true;
      }
      if (ExternalReferences.isScriptUrl(value)) {
        findings.scripts = true;
      }
      MarkupScan.readAttribute({ name, attribute, value, findings });
    }
  }

  private static readAttribute(props: {
    name: string;
    attribute: string;
    value: string;
    findings: MarkupFindings;
  }): void {
    const { name, attribute, value, findings } = props;
    if (
      urlAttributes.some((candidate) => candidate === attribute) ||
      attribute === 'xml:base' ||
      (attribute === 'data' && name === 'object') ||
      (MarkupScan.localName(attribute) === 'href' &&
        !navigationElements.includes(MarkupScan.localName(name)))
    ) {
      MarkupScan.addMarkupUrl(findings, value);
    }
    if (
      ((attribute === 'src' && ['iframe', 'frame', 'embed'].includes(name)) ||
        (attribute === 'data' && name === 'object')) &&
      ExternalReferences.isEmbeddedDocument(value)
    ) {
      findings.externalReferences.push(value);
    }
    if (attribute === 'srcset' || attribute === 'imagesrcset') {
      MarkupScan.addExternal(findings, ExternalReferences.inSrcset(value));
    }
    if (attribute === 'style' || /url\(|image-set\(/i.test(value)) {
      MarkupScan.addExternal(findings, ExternalReferences.inCss(value));
    }
    if (attribute === 'srcdoc') {
      const nested = MarkupScan.scan(value);
      findings.scripts ||= nested.scripts;
      findings.refresh ||= nested.refresh;
      findings.base ||= nested.base;
      MarkupScan.addExternal(findings, nested.externalReferences, true);
    }
  }

  private static readAnimation(props: {
    attributes: Record<string, string>;
    findings: MarkupFindings;
  }): void {
    const { attributes, findings } = props;
    const target = MarkupScan.localName(
      attributes['attributename']?.trim().toLowerCase() ?? '',
    );
    if (target !== 'href') {
      return;
    }
    for (const attribute of animatedValueAttributes) {
      for (const value of (attributes[attribute] ?? '').split(';')) {
        if (ExternalReferences.isScriptUrl(value)) {
          findings.scripts = true;
        }
        MarkupScan.addMarkupUrl(findings, value);
      }
    }
  }

  private static addExternal(
    findings: MarkupFindings,
    urls: string[],
    alreadyChecked = false,
  ): void {
    for (const url of urls) {
      if (alreadyChecked || ExternalReferences.isExternal(url)) {
        findings.externalReferences.push(url);
      }
    }
  }

  /** Adds a URL the markup names directly, and those a `data:text/css` stylesheet behind it loads. URLs found in CSS come with their stylesheets already read, so they go to `addExternal` alone. */
  private static addMarkupUrl(findings: MarkupFindings, url: string): void {
    MarkupScan.addExternal(findings, [
      url,
      ...ExternalReferences.inDataStylesheet(url),
    ]);
  }
}
