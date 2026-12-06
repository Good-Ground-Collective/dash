import { z } from 'zod';

const responseHeadersPropsSchema = z.object({
  webOrigin: z.url().describe('The one origin allowed to frame responses.'),
});

/**
 * The headers every response carries. The CSP `sandbox` directive gives every response an opaque origin, even when its URL is opened directly, so nothing served here can read Dash's cookies or act as the site. It grants `allow-scripts` and nothing else: never `allow-same-origin`, and no other `allow-*` token unless a ticket adds one with its reason.
 */
export class ResponseHeaders {
  private readonly webOrigin: string;

  constructor(props: z.input<typeof responseHeadersPropsSchema>) {
    this.webOrigin = responseHeadersPropsSchema.parse(props).webOrigin;
  }

  /** The headers for any response. */
  forResponse() {
    return {
      'content-security-policy': this.contentSecurityPolicy(),
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    };
  }

  /** The headers for a thumbnail, which also lets Dash's pages load it as an image. */
  forThumbnail() {
    return {
      ...this.forResponse(),
      'cross-origin-resource-policy': 'cross-origin',
    };
  }

  contentSecurityPolicy(): string {
    return [
      'sandbox allow-scripts',
      "default-src 'none'",
      "script-src 'unsafe-inline'",
      "style-src 'unsafe-inline'",
      'img-src data: blob:',
      'font-src data:',
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      `frame-ancestors ${this.webOrigin}`,
    ].join('; ');
  }
}
