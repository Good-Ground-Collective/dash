import { describe, expect, it } from 'vitest';
import {
  type ArtifactTextAnchor,
  artifactTextAnchorSchema,
} from '#lib/artifacts/passages/artifact-text-anchor.ts';

const loneSurrogate = '\ud83d';
const emoji = '\u{1f600}';

class Samples {
  static anchor(
    overrides: Partial<
      Pick<ArtifactTextAnchor, 'quote' | 'prefix' | 'suffix'>
    > = {},
  ) {
    return {
      quote: 'grouped layout',
      prefix: 'moves to the ',
      suffix: ' next week.',
      sourceLines: { start: 3, end: 3 },
      ...overrides,
    };
  }
}

describe('artifactTextAnchorSchema', () => {
  it('rejects a lone surrogate in the prefix', () => {
    const result = artifactTextAnchorSchema.safeParse(
      Samples.anchor({ prefix: `${loneSurrogate}a` }),
    );

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'Text must not contain half of a surrogate pair',
    );
  });

  it('rejects a lone surrogate in the quote', () => {
    const result = artifactTextAnchorSchema.safeParse(
      Samples.anchor({ quote: `a${loneSurrogate}` }),
    );

    expect(result.success).toBe(false);
  });

  it('rejects a lone surrogate in the suffix', () => {
    const result = artifactTextAnchorSchema.safeParse(
      Samples.anchor({ suffix: `${loneSurrogate}a` }),
    );

    expect(result.success).toBe(false);
  });

  it('accepts a well-formed emoji in the prefix, quote and suffix', () => {
    const result = artifactTextAnchorSchema.safeParse(
      Samples.anchor({
        quote: `go ${emoji}`,
        prefix: `${emoji} then `,
        suffix: ` ${emoji}`,
      }),
    );

    expect(result.success).toBe(true);
  });
});
