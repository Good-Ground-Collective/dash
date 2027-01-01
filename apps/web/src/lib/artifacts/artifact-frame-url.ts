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

/** A frame's address, or why it could not be built. The refusal is one line of plain text, so it stays readable in a browser console that doesn't expand error objects. */
export type ArtifactFrameAddress =
  { url: string; refusal: null } | { url: null; refusal: string };

/** Where the artifact origin serves the wrapper for a version's variant. */
export class ArtifactFrameUrl {
  static of(props: {
    origin: string;
    versionId: string;
    variantKey: string;
    preference: ThemePreference;
    width: number | null;
    nonce: string;
  }): ArtifactFrameAddress {
    const result = artifactFrameUrlPropsSchema.safeParse(props, {
      reportInput: true,
    });
    if (!result.success) {
      return {
        url: null,
        refusal: `Artifact frame address not built. Invalid: ${ArtifactFrameUrl.invalidFields(result.error.issues)}`,
      };
    }

    const parsed = result.data;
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
    return { url: url.toString(), refusal: null };
  }

  /** Each invalid field with its value, such as `variantKey = ""`. The nonce is what lets a frame speak to Dash, so its value is never written out. */
  private static invalidFields(issues: z.core.$ZodIssue[]): string {
    const fields = issues.map((issue) => {
      const field = issue.path.join('.');
      if (field === 'nonce') return field;

      const json = JSON.stringify(issue.input) ?? 'null';
      return `${field} = ${json === 'null' ? String(issue.input) : json}`;
    });
    return [...new Set(fields)].join(', ');
  }
}
