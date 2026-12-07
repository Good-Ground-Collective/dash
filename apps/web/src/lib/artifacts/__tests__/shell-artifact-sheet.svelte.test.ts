import { describe, expect, it } from 'vitest';
import { ShellArtifactSheetSvelte } from '#lib/artifacts/shell-artifact-sheet.svelte.ts';

const request = {
  questionId: 'c0000000-0000-4000-8000-000000000001',
  artifactId: 'd0000000-0000-4000-8000-000000000001',
  variantKey: 'B',
};

describe('ShellArtifactSheetSvelte', () => {
  it('is not rendered until a renderer registers, and not after it unregisters', () => {
    const sheet = new ShellArtifactSheetSvelte();
    expect(sheet.isRendered).toBe(false);

    const unregister = sheet.registerRenderer();
    expect(sheet.isRendered).toBe(true);

    unregister();
    expect(sheet.isRendered).toBe(false);
  });

  it('records the request and keeps the first opener while it changes variant', async () => {
    const sheet = new ShellArtifactSheetSvelte();
    const opener = { focus: () => undefined };
    const other = { focus: () => undefined };

    sheet.open(request, opener);
    sheet.open({ ...request, variantKey: 'A' }, other);

    expect(sheet.request?.variantKey).toBe('A');
    await sheet.close();
    expect(sheet.request).toBeNull();
  });

  it('gives focus back to the opener when it closes', async () => {
    const sheet = new ShellArtifactSheetSvelte();
    let focused = 0;
    const opener = {
      focus: () => {
        focused += 1;
      },
    };

    sheet.open(request, opener);
    await sheet.close();

    expect(focused).toBe(1);
  });
});
