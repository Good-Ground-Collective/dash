import { z } from 'zod';
import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';

export const artifactOriginSchema = z
  .url({ protocol: /^https?$/u })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message:
      'Expected a bare origin such as https://example.com, with no path or trailing slash',
  });

const artifactFrameUrlPropsSchema = z.object({
  origin: artifactOriginSchema,
  versionId: z.uuid(),
  variantKey: z.string().min(1),
  preference: z.object({
    theme: z.string(),
    mode: z.string(),
  }),
  width: z.number().int().positive().nullable(),
  nonce: z.string().min(1),
});

/** Where the artifact origin serves the wrapper for a version's variant. */
export class ArtifactFrameUrl {
  static of(props: {
    origin: string;
    versionId: string;
    variantKey: string;
    preference: ThemePreference;
    width: number | null;
    nonce: string;
  }): string {
    const parsed = artifactFrameUrlPropsSchema.parse(props);
    const url = new URL(
      `/v/${encodeURIComponent(parsed.versionId)}/${encodeURIComponent(parsed.variantKey)}`,
      parsed.origin,
    );
    url.searchParams.set('theme', parsed.preference.theme);
    url.searchParams.set('mode', parsed.preference.mode);
    if (parsed.width !== null) {
      url.searchParams.set('width', String(parsed.width));
    }
    url.searchParams.set('nonce', parsed.nonce);
    return url.toString();
  }
}
