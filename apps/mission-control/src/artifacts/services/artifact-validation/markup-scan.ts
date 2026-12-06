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
        if (name === 'style') {
          openStyles.push(name);
        }
        MarkupScan.readElement({ name, attributes, findings });
      },
      onclosetag: (name) => {
        if (name === 'style') {
          openStyles.pop();
        }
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

  private static readElement(props: {
    name: string;
    attributes: Record<string, string>;
    findings: MarkupFindings;
  }): void {
    const { name, attributes, findings } = props;
    if (name === 'base') {
      findings.base = true;
    }
    if (name === 'script') {
      findings.scripts = true;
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
      if (/^[\s\u0000-\u001f]*javascript:/i.test(value)) {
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
      (attribute === 'data' && name === 'object') ||
      ((attribute === 'href' || attribute === 'xlink:href') &&
        !navigationElements.includes(name))
    ) {
      MarkupScan.addExternal(findings, [value]);
    }
    if (attribute === 'srcset' || attribute === 'imagesrcset') {
      MarkupScan.addExternal(findings, ExternalReferences.inSrcset(value));
    }
    if (attribute === 'style' || /^\s*url\(/i.test(value)) {
      MarkupScan.addExternal(findings, ExternalReferences.inCss(value));
    }
    if (attribute === 'srcdoc') {
      const nested = MarkupScan.scan(value);
      findings.scripts ||= nested.scripts;
      MarkupScan.addExternal(findings, nested.externalReferences, true);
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
}
