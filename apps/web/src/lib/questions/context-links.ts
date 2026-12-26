import { z } from 'zod';

const webAddressSchema = z.url({ protocol: /^https?$/u });

/** The links an agent writes. */
export class ContextLinks {
  /**
   * Whether an address is safe to open: a web page. A `javascript:` or `data:` address, or a
   * relative one that would lead into Dash itself, is not.
   */
  static opens(url: string): boolean {
    return webAddressSchema.safeParse(url).success;
  }
}
