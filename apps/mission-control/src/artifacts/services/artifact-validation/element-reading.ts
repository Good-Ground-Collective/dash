import { ExternalReferences } from '#src/artifacts/services/artifact-validation/external-references.ts';
import type {
  MarkupAttribute,
  MarkupFindings,
} from '#src/artifacts/services/artifact-validation/markup-findings.ts';

const urlAttributes = ['src', 'poster', 'background'];
const navigationElements = ['a', 'area'];
const animationElements = ['set', 'animate'];
const animatedValueAttributes = ['to', 'from', 'by', 'values'];
const framingElements = ['iframe', 'frame', 'embed'];

/** Reads one element's name and attributes, in HTML or SVG, and records what a browser could load or run because of them. The two documents differ in how they are tokenized, not in what an element means. */
export class ElementReading {
  static emptyFindings(): MarkupFindings {
    return {
      viewport: false,
      base: false,
      refresh: false,
      scripts: false,
      externalReferences: [],
      unreadable: null,
    };
  }

  static localName(name: string): string {
    return name.slice(name.lastIndexOf(':') + 1);
  }

  /** Records what `name` and its `attributes` load or run. Page-level elements, `<base>` and `<meta>`, count only in an HTML document. */
  static read(props: {
    name: string;
    attributes: readonly MarkupAttribute[];
    findings: MarkupFindings;
    html: boolean;
  }): void {
    const { name, attributes, findings, html } = props;
    const local = ElementReading.localName(name).toLowerCase();
    if (html && local === 'base') {
      findings.base = true;
    }
    if (local === 'script') {
      findings.scripts = true;
    }
    if (animationElements.includes(local)) {
      ElementReading.readAnimation({ attributes, findings });
    }
    if (html && local === 'meta') {
      ElementReading.readMeta({ attributes, findings });
    }

    for (const [attribute, value] of attributes) {
      const lowered = attribute.toLowerCase();
      if (lowered.startsWith('on') && !lowered.startsWith('xmlns')) {
        findings.scripts = true;
      }
      if (ExternalReferences.isScriptUrl(value)) {
        findings.scripts = true;
      }
      ElementReading.readAttribute({
        local,
        attribute: lowered,
        value,
        findings,
      });
    }
  }

  /** Records what a stylesheet loads. A style element's text arrives in pieces, so callers pass it once, whole, when the element ends. */
  static readStylesheet(css: string, findings: MarkupFindings): void {
    ElementReading.addExternal(findings, ExternalReferences.inCss(css));
  }

  /** Adds a URL the markup names directly, and those a `data:text/css` stylesheet behind it loads. URLs found in CSS come with their stylesheets already read, so they go to `addExternal` alone. */
  static addMarkupUrl(findings: MarkupFindings, url: string): void {
    ElementReading.addExternal(findings, [
      url,
      ...ExternalReferences.inDataStylesheet(url),
    ]);
  }

  static addExternal(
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

  private static readMeta(props: {
    attributes: readonly MarkupAttribute[];
    findings: MarkupFindings;
  }): void {
    const { attributes, findings } = props;
    for (const [attribute, value] of attributes) {
      const content = value.trim().toLowerCase();
      const name = attribute.toLowerCase();
      findings.viewport ||= name === 'name' && content === 'viewport';
      findings.refresh ||= name === 'http-equiv' && content === 'refresh';
    }
  }

  private static readAttribute(props: {
    local: string;
    attribute: string;
    value: string;
    findings: MarkupFindings;
  }): void {
    const { local, attribute, value, findings } = props;
    if (
      urlAttributes.includes(attribute) ||
      attribute === 'xml:base' ||
      (attribute === 'data' && local === 'object') ||
      (ElementReading.localName(attribute) === 'href' &&
        !navigationElements.includes(local))
    ) {
      ElementReading.addMarkupUrl(findings, value);
    }
    if (
      ((attribute === 'src' && framingElements.includes(local)) ||
        (attribute === 'data' && local === 'object')) &&
      ExternalReferences.isEmbeddedDocument(value)
    ) {
      findings.externalReferences.push(value);
    }
    if (attribute === 'srcset' || attribute === 'imagesrcset') {
      ElementReading.addExternal(findings, ExternalReferences.inSrcset(value));
    }
    if (attribute === 'style' || /url\(|image-set\(/i.test(value)) {
      ElementReading.addExternal(findings, ExternalReferences.inCss(value));
    }
  }

  private static readAnimation(props: {
    attributes: readonly MarkupAttribute[];
    findings: MarkupFindings;
  }): void {
    const { attributes, findings } = props;
    const targetsHref = attributes.some(
      ([name, value]) =>
        name.toLowerCase() === 'attributename' &&
        ElementReading.localName(value.trim().toLowerCase()) === 'href',
    );
    if (!targetsHref) {
      return;
    }

    for (const [name, value] of attributes) {
      if (!animatedValueAttributes.includes(name.toLowerCase())) {
        continue;
      }
      for (const step of value.split(';')) {
        if (ExternalReferences.isScriptUrl(step)) {
          findings.scripts = true;
        }
        ElementReading.addMarkupUrl(findings, step);
      }
    }
  }
}
