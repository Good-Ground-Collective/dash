const externalUrlPattern = /^(?:https?:|\/\/)/;
const cssUrlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
const cssImageSetPattern =
  /image-set\(((?:"[^"]*"|'[^']*'|\([^)]*\)|[^()"'])*)\)/gi;
const quotedStringPattern = /"([^"]*)"|'([^']*)'/g;
const cssImportPattern = /@import\s*(?:"([^"]*)"|'([^']*)')/gi;
const cssCommentPattern = /\/\*[\s\S]*?\*\//g;
const cssHexEscapePattern = /\\([0-9a-f]{1,6})\s?/gi;
const cssEscapePattern = /\\(.)/g;
const cssContinuationPattern = /\\(?:\r\n|[\n\r\f])/g;
const cssDataUrlPattern = /^data:text\/css(?:;[^,]*)?,/i;

/** Decides which URLs reach outside the artifact, and finds the URLs that stylesheets and `srcset` values hold. */
export class ExternalReferences {
  /** Whether a browser would fetch `url` from another origin: `http:`, `https:` or protocol-relative, however it is spaced or slashed. `data:` URLs and in-page fragments are not external. */
  static isExternal(url: string): boolean {
    const normalized = ExternalReferences.stripped(url)
      .replaceAll('\\', '/')
      .toLowerCase();
    return externalUrlPattern.test(normalized);
  }

  /** Whether a browser would run `url` as script: a `javascript:` scheme, however it is cased, padded with control characters or split by tabs and line breaks. */
  static isScriptUrl(url: string): boolean {
    return /^javascript:/i.test(ExternalReferences.stripped(url));
  }

  /** Whether `url` is a `data:` URL whose content is not an inert raster image, so a browser would load it as a document that can fetch things of its own. */
  static isEmbeddedDocument(url: string): boolean {
    const normalized = ExternalReferences.stripped(url).toLowerCase();
    return (
      normalized.startsWith('data:') &&
      !/^data:image\/(?:png|jpeg|gif|webp)[;,]/.test(normalized)
    );
  }

  /** The URLs a stylesheet or style attribute loads with `url()`, `@import` or a string in `image-set()`, each once, and those a `data:text/css` stylesheet among them loads in turn. */
  static inCss(css: string): string[] {
    return ExternalReferences.cssUrls(css, new Set());
  }

  /** The URLs the stylesheet in a `data:text/css` URL loads, or none for any other URL. */
  static inDataStylesheet(url: string): string[] {
    return ExternalReferences.dataStylesheetUrls(url, new Set());
  }

  /** The URL of each candidate in a `srcset` value, which may itself hold commas as a `data:` URL does. */
  static inSrcset(srcset: string): string[] {
    const urls: string[] = [];
    let index = 0;
    while (index < srcset.length) {
      while (index < srcset.length && /[\s,]/.test(srcset.charAt(index))) {
        index += 1;
      }
      const start = index;
      while (index < srcset.length && !/\s/.test(srcset.charAt(index))) {
        index += 1;
      }
      const candidate = srcset.slice(start, index);
      if (candidate === '') {
        break;
      }
      urls.push(candidate.replace(/,+$/, ''));
      if (!candidate.endsWith(',')) {
        while (index < srcset.length && srcset.charAt(index) !== ',') {
          index += 1;
        }
      }
    }
    return urls;
  }

  /** The distinct URLs `css` names, then those its data stylesheets load. `seen` holds every URL already expanded in this traversal, so each data stylesheet is read once however often or deeply it is named, and the work stays linear in the size of the content. */
  private static cssUrls(css: string, seen: Set<string>): string[] {
    const plain = css
      .replace(cssCommentPattern, '')
      .replace(cssContinuationPattern, '')
      .replace(cssHexEscapePattern, (_match, hex: string) =>
        String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)),
      )
      .replace(cssEscapePattern, '$1');
    const urls = new Set<string>();
    for (const pattern of [cssUrlPattern, cssImportPattern]) {
      for (const match of plain.matchAll(pattern)) {
        urls.add(match[1] ?? match[2] ?? match[3] ?? '');
      }
    }
    for (const set of plain.matchAll(cssImageSetPattern)) {
      for (const quoted of (set[1] ?? '').matchAll(quotedStringPattern)) {
        urls.add(quoted[1] ?? quoted[2] ?? '');
      }
    }
    const distinct = [...urls];
    return [
      ...distinct,
      ...distinct.flatMap((url) =>
        ExternalReferences.dataStylesheetUrls(url, seen),
      ),
    ];
  }

  private static dataStylesheetUrls(url: string, seen: Set<string>): string[] {
    if (seen.has(url)) {
      return [];
    }
    seen.add(url);
    const nested = ExternalReferences.cssInDataUrl(url);
    return nested === null ? [] : ExternalReferences.cssUrls(nested, seen);
  }

  /** The stylesheet a `data:text/css` URL holds, or `null` for any other URL. */
  private static cssInDataUrl(url: string): string | null {
    const normalized = ExternalReferences.stripped(url);
    const header = cssDataUrlPattern.exec(normalized)?.[0];
    if (header === undefined) {
      return null;
    }
    const payload = normalized.slice(header.length);
    if (/;base64,$/i.test(header)) {
      return Buffer.from(payload, 'base64').toString('utf8');
    }
    try {
      return decodeURIComponent(payload.replace(/%(?![0-9a-f]{2})/gi, '%25'));
    } catch {
      return payload.replace(/%([0-9a-f]{2})/gi, (_escape, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
    }
  }

  private static stripped(url: string): string {
    return url.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '');
  }
}
