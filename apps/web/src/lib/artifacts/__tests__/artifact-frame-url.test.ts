import { describe, expect, it } from 'vitest';
import { ArtifactFrameUrl } from '#lib/artifacts/artifact-frame-url.ts';

const versionId = 'a0000000-0000-4000-8000-000000000001';

const valid = {
  origin: 'https://artifacts.example.test',
  versionId,
  variantKey: 'a',
  preference: { theme: 'disciplined', mode: 'light' },
  width: null,
  nonce: 'frame-nonce-1234',
} as const;

describe('ArtifactFrameUrl', () => {
  it('addresses the variant on the artifact origin with the theme, mode, width and nonce', () => {
    const { url } = ArtifactFrameUrl.of({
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
    const { url } = ArtifactFrameUrl.of({
      origin: 'https://artifacts.example.test',
      versionId,
      variantKey: 'a',
      preference: { theme: 'disciplined', mode: 'light' },
      width: null,
      nonce: 'frame-nonce-1234',
    });

    expect(new URL(url ?? '').searchParams.has('width')).toBe(false);
  });

  it('names the invalid field and its value in a readable line', () => {
    expect(ArtifactFrameUrl.of({ ...valid, variantKey: '' }).refusal).toBe(
      'Artifact frame address not built. Invalid: variantKey = ""',
    );
  });

  it('names every invalid field once, and nothing that was valid', () => {
    expect(
      ArtifactFrameUrl.of({
        ...valid,
        origin: 'https://artifacts.example.test/',
        versionId: 'latest',
        width: -1.5,
      }).refusal,
    ).toBe(
      'Artifact frame address not built. Invalid: origin = "https://artifacts.example.test/", versionId = "latest", width = -1.5',
    );
  });

  it('shows a value that JSON has no form for as it is', () => {
    expect(ArtifactFrameUrl.of({ ...valid, width: Number.NaN }).refusal).toBe(
      'Artifact frame address not built. Invalid: width = NaN',
    );
  });

  it('names an invalid nonce without its value', () => {
    expect(ArtifactFrameUrl.of({ ...valid, nonce: '' }).refusal).toBe(
      'Artifact frame address not built. Invalid: nonce',
    );
  });
});
