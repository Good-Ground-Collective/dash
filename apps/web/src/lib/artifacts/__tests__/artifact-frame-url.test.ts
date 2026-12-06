import { describe, expect, it } from 'vitest';
import { ArtifactFrameUrl } from '#lib/artifacts/artifact-frame-url.ts';

const versionId = 'a0000000-0000-4000-8000-000000000001';

describe('ArtifactFrameUrl', () => {
  it('addresses the variant on the artifact origin with the theme, mode, width and nonce', () => {
    const url = ArtifactFrameUrl.of({
      origin: 'https://artifacts.example.test',
      versionId,
      variantKey: 'option a',
      preference: { theme: 'characters', mode: 'dark' },
      width: 420,
      nonce: 'frame-nonce-1234',
    });

    expect(url).toBe(
      `https://artifacts.example.test/v/${versionId}/option%20a?theme=characters&mode=dark&width=420&nonce=frame-nonce-1234`,
    );
  });

  it('leaves the width out when the frame fills its container', () => {
    const url = ArtifactFrameUrl.of({
      origin: 'https://artifacts.example.test',
      versionId,
      variantKey: 'a',
      preference: { theme: 'disciplined', mode: 'light' },
      width: null,
      nonce: 'frame-nonce-1234',
    });

    expect(new URL(url).searchParams.has('width')).toBe(false);
  });
});
