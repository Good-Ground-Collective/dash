import { describe, expect, it } from 'vitest';
import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

const [mockups] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const ask = mockups ?? Asking.card().ask;
const [artifact] = ask.artifacts ?? [];

describe('ArtifactSheetWording', () => {
  it('names the sheet after the first question, apart from the stack', () => {
    expect(ArtifactSheetWording.title(ask)).toBe('Sheet: Which layout?');
  });

  it('calls a question whose options pick variants Choose', () => {
    expect(ArtifactSheetWording.mode(ask)).toBe('Choose');
  });

  it('calls a question about a mockup to mark up Comment, and one about a document or flow Review', () => {
    const plain = Asking.card().ask;
    const kind = (value: 'html' | 'image' | 'markdown' | 'mermaid') => ({
      ...plain,
      artifacts: (ask.artifacts ?? []).map((artifact) => ({
        ...artifact,
        kind: value,
      })),
    });

    expect(ArtifactSheetWording.mode(kind('html'))).toBe('Comment');
    expect(ArtifactSheetWording.mode(kind('image'))).toBe('Comment');
    expect(ArtifactSheetWording.mode(kind('markdown'))).toBe('Review');
    expect(ArtifactSheetWording.mode(kind('mermaid'))).toBe('Review');
    expect(ArtifactSheetWording.mode(plain)).toBe('Review');
  });

  it('counts from one', () => {
    expect(ArtifactSheetWording.position({ position: 1, total: 3 })).toBe(
      '2 of 3',
    );
  });

  it('labels the frame with the file title, the version and sandboxed', () => {
    expect(artifact).toBeDefined();
    if (artifact === undefined) return;
    expect(ArtifactSheetWording.frameLabel(artifact)).toBe(
      'Benches layout · v3 · sandboxed',
    );
  });

  it('reads a pick as Choose and its variant key, and any other option as its label', () => {
    expect(
      ArtifactSheetWording.pick({ label: 'Dense table', variantKey: 'A' }),
    ).toBe('Choose A');
    expect(
      ArtifactSheetWording.pick({ label: 'Neither', variantKey: null }),
    ).toBe('Neither');
  });

  it('says nothing goes to the agent until Send, for a pick and for a note', () => {
    expect(ArtifactSheetWording.proposedPick('otter')).toBe(
      'Picked inside the artifact. Nothing goes to otter until you press Send.',
    );
    expect(ArtifactSheetWording.proposedNote('otter')).toContain(
      'Nothing goes to otter until you press Send.',
    );
  });

  it('says which version the frame updated to', () => {
    expect(ArtifactSheetWording.updated(4)).toBe('Updated to v4');
  });

  it('links Studio to the question on the web origin', () => {
    expect(
      ArtifactSheetWording.studioPath('c0000000-0000-4000-8000-000000000001'),
    ).toBe('/questions/c0000000-0000-4000-8000-000000000001');
  });
});
