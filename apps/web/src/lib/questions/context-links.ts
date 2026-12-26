import { webUrlSchema } from '#lib/api/web-url/web-url-schema.ts';

/** The links an agent writes. */
export class ContextLinks {
  /**
   * Whether an address is safe to open: a web page. A `javascript:` or `data:` address, or a
   * relative one that would lead into Dash itself, is not.
   */
  static opens(url: string): boolean {
    return webUrlSchema.safeParse(url).success;
  }
}
