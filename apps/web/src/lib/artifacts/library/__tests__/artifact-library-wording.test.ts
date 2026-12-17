import { describe, expect, it } from 'vitest';
import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';

const now = new Date('2026-12-04T12:00:00.000Z');

describe('ArtifactLibraryWording.ago', () => {
  it.each([
    ['2026-12-04T11:59:40.000Z', 'just now'],
    ['2026-12-04T11:56:00.000Z', '4m ago'],
    ['2026-12-04T09:00:00.000Z', '3h ago'],
    ['2026-12-02T12:00:00.000Z', '2d ago'],
    ['2026-12-05T12:00:00.000Z', 'just now'],
  ])('puts %s as %s', (at, expected) => {
    expect(ArtifactLibraryWording.ago({ at: new Date(at), now })).toBe(
      expected,
    );
  });
});

describe('ArtifactLibraryWording.byline', () => {
  it('names the agent, the ticket and the time', () => {
    expect(
      ArtifactLibraryWording.byline({
        agent: 'juniper',
        ticket: 'acme/app#11',
        at: new Date('2026-12-04T09:00:00.000Z'),
        now,
      }),
    ).toBe('juniper · acme/app#11 · 3h ago');
  });

  it('leaves out an agent or ticket the artifact does not name', () => {
    expect(
      ArtifactLibraryWording.byline({
        agent: undefined,
        ticket: undefined,
        at: new Date('2026-12-04T09:00:00.000Z'),
        now,
      }),
    ).toBe('3h ago');
  });
});
