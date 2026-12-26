import { describe, expect, it, vi } from 'vitest';
import { ShellArtifactSheetSvelte } from '#lib/artifacts/shell-artifact-sheet.svelte.ts';
import { PageStudioDialogSvelte } from '#lib/artifacts/studio/dialog/page-studio-dialog.svelte.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';

const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.questionWithArtifacts({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
  }),
);
const request = {
  questionId: cards[0]?.ask.questionId ?? '',
  artifactId: cards[0]?.ask.artifacts?.[0]?.artifactId ?? '',
  variantKey: 'A',
};

describe('PageStudioDialogSvelte', () => {
  it('opens on a listed question’s artifact, and gives focus back on close', async () => {
    const dialog = new PageStudioDialogSvelte({ cards: () => cards });
    const opener = { focus: vi.fn() };

    expect(dialog.open(request, opener)).toBe(true);
    expect(dialog.request).toEqual(request);

    await dialog.close();
    expect(dialog.request).toBeNull();
    expect(opener.focus).toHaveBeenCalledOnce();
  });

  it('opens nothing for a question it does not hold or an artifact it does not show', () => {
    const dialog = new PageStudioDialogSvelte({ cards: () => cards });

    expect(dialog.open({ ...request, questionId: 'other' }, null)).toBe(false);
    expect(dialog.open({ ...request, artifactId: 'other' }, null)).toBe(false);
    expect(dialog.request).toBeNull();
  });

  it('hands what it shows to the sheet with the same opener', async () => {
    const dialog = new PageStudioDialogSvelte({ cards: () => cards });
    const opener = { focus: vi.fn() };
    const sheet = new ShellArtifactSheetSvelte();
    dialog.open(request, opener);

    dialog.handOver(sheet);
    expect(sheet.request).toEqual(request);
    await sheet.close();
    expect(opener.focus).toHaveBeenCalledOnce();

    expect(dialog.request).toBeNull();
  });
});
