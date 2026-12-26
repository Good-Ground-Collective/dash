import { describe, expect, it } from 'vitest';
import { ArtifactLiveEvents } from '#lib/artifacts/artifact-live-events.ts';

const shown = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';

describe('ArtifactLiveEvents.versionAcceptedFor', () => {
  it('keeps the event name and accepts a version of the artifact shown', () => {
    const event = ArtifactLiveEvents.versionAcceptedFor(() => shown);

    expect(event.name).toBe('artifact.version-accepted');
    expect(event.schema.safeParse({ artifactId: shown }).success).toBe(true);
  });

  it.each([
    ['another artifact', shown, other],
    ['any artifact while none is shown', null, other],
  ])('drops a version of %s', (_which, artifactId, accepted) => {
    const event = ArtifactLiveEvents.versionAcceptedFor(() => artifactId);

    expect(event.schema.safeParse({ artifactId: accepted }).success).toBe(
      false,
    );
  });
});
