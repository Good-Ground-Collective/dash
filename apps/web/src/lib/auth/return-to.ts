import { z } from 'zod';

const localPathSchema = z
  .string()
  .refine(
    (value) =>
      value.startsWith('/') &&
      !value.startsWith('//') &&
      !value.includes('\\') &&
      new URL(value, 'http://dash.invalid').origin === 'http://dash.invalid',
    'A return path stays on this site.',
  );

/** Where sign-in sends the person afterwards. Only paths on this site count, so a crafted link can't bounce someone to another one. */
export class ReturnTo {
  static readonly HOME = '/';

  /** The path from a `returnTo` query value, or home when it is missing or leaves the site. */
  static parse(value: string | null): string {
    const parsed = localPathSchema.safeParse(value);
    return parsed.success ? parsed.data : ReturnTo.HOME;
  }

  /** The sign-in address that brings the person back to `path` afterwards. */
  static signInFor(path: string): string {
    return `/sign-in?returnTo=${encodeURIComponent(ReturnTo.parse(path))}`;
  }
}
