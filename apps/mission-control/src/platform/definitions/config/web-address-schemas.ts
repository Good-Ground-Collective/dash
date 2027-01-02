import { z } from 'zod';

export const webOriginSchema = z
  .url({ protocol: /^https?$/u })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message:
      'Expected a bare origin such as https://example.com, with no path or trailing slash',
  });

/** Mission Control's public address: an origin plus an optional path prefix a proxy strips, with no trailing slash, query or fragment. */
export const publicBaseUrlSchema = z.url({ protocol: /^https?$/u }).refine(
  (value) => {
    const { search, hash, href } = new URL(value);
    return !search && !hash && href.replace(/\/$/u, '') === value;
  },
  { message: 'Expected an origin with an optional path prefix' },
);
