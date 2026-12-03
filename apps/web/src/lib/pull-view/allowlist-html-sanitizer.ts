import sanitizeHtml, { type IOptions } from 'sanitize-html';

/** Makes HTML from people Dash does not know safe to put in a page. The server runs it on every body before the page data is built; the browser never sees unsanitized HTML. */
export interface HtmlSanitizer {
  /** The HTML with everything outside what a rendered comment needs removed. */
  sanitize(html: string): string;
}

const alertClasses = ['note', 'tip', 'important', 'warning', 'caution'].map(
  (kind) => `markdown-alert-${kind}`,
);

const markdownClasses = [
  'markdown-alert',
  'markdown-alert-title',
  ...alertClasses,
  'contains-task-list',
  'task-list-item',
  'task-list-item-checkbox',
];

const openableLink = /^(https?:|mailto:)/iu;

/** The image hosts GitHub serves a rendered body's pictures from. */
class GitHubImageHosts {
  static allows(src: string): boolean {
    const address = URL.parse(src);
    if (address === null || address.protocol !== 'https:') {
      return false;
    }
    const host = address.hostname.toLowerCase();
    return (
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com') ||
      (host === 'github.com' &&
        address.pathname.startsWith('/user-attachments/'))
    );
  }
}

const options: IOptions = {
  allowedTags: [
    'a',
    'abbr',
    'b',
    'blockquote',
    'br',
    'caption',
    'cite',
    'code',
    'dd',
    'del',
    'details',
    'div',
    'dl',
    'dt',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'input',
    'ins',
    'kbd',
    'li',
    'mark',
    'ol',
    'p',
    'pre',
    'q',
    's',
    'samp',
    'small',
    'span',
    'strike',
    'strong',
    'sub',
    'summary',
    'sup',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'tr',
    'tt',
    'ul',
    'var',
    'wbr',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: [
      'src',
      'alt',
      'title',
      'width',
      'height',
      'loading',
      'referrerpolicy',
    ],
    input: ['type', 'checked', 'disabled'],
    details: ['open'],
    th: ['align', 'colspan', 'rowspan'],
    td: ['align', 'colspan', 'rowspan'],
    ol: ['start'],
    '*': ['class'],
  },
  allowedClasses: { '*': markdownClasses },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => {
      const { href, ...rest } = attribs;
      if (href === undefined || !openableLink.test(href)) {
        return { tagName, attribs: rest };
      }
      return {
        tagName,
        attribs: {
          ...rest,
          href,
          rel: 'noreferrer noopener',
          target: '_blank',
        },
      };
    },
    img: (tagName, attribs) => {
      const { src, ...rest } = attribs;
      const attributes = {
        ...rest,
        loading: 'lazy',
        referrerpolicy: 'no-referrer',
      };
      if (src === undefined || !GitHubImageHosts.allows(src)) {
        return { tagName, attribs: attributes };
      }
      return { tagName, attribs: { ...attributes, src } };
    },
    input: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, disabled: 'disabled' },
    }),
  },
  exclusiveFilter: (frame) =>
    frame.tag === 'input' && frame.attribs['type'] !== 'checkbox',
};

/**
 * Keeps the tags, attributes and classes GitHub's rendered markdown uses and nothing else:
 * no scripts, event handlers, `style`, frames or forms, links only to web and mail
 * addresses, and images only from GitHub's image hosts (anything else, such as a Dash URL, loses its `src`). Links open in a new tab without a referrer.
 * Comments come from anyone who can comment on a repository, so every body is treated as
 * hostile even though GitHub sanitizes it first.
 */
export class AllowlistHtmlSanitizer implements HtmlSanitizer {
  sanitize(html: string): string {
    return sanitizeHtml(html, options);
  }
}

export const htmlSanitizer: HtmlSanitizer = new AllowlistHtmlSanitizer();
