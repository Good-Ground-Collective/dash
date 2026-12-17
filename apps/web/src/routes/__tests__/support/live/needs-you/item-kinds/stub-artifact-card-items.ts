import { libraryArtifactIds } from '#support/artifacts/artifact-library-samples.ts';

const thumbnail =
  'data:image/svg+xml;utf8,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2748%27 height=%2748%27%3E%3Crect width=%2748%27 height=%2748%27 fill=%27%23888%27/%3E%3C/svg%3E';

/** An artifact an agent made for the viewer, listed quietly and not counted. */
export interface StubArtifactToLookAtNeedsYouItem {
  id: string;
  kind: 'artifact_to_look_at';
  artifactId: string;
  title: string;
  thumbnailUrl: string | null;
  agentName: string;
  openedAt: string;
  resolvedAt: string | null;
}

/** An item of a kind a newer Mission Control sends, which this build was not written for. */
export interface StubUnknownKindNeedsYouItem {
  id: string;
  kind: 'future_kind';
  openedAt: string;
  resolvedAt: string | null;
}

/** The artifact cards, and the item of an unknown kind, the Needs you stub can hold. */
export class StubArtifactCardItems {
  static readonly NAMES = [
    'artifact-card',
    'artifact-card-pending',
    'future-kind',
  ] as const;

  static isName(name: string): name is (typeof this.NAMES)[number] {
    return StubArtifactCardItems.NAMES.some((known) => known === name);
  }

  static named(props: {
    name: (typeof StubArtifactCardItems.NAMES)[number];
    minutesAgo: number;
  }): StubArtifactToLookAtNeedsYouItem | StubUnknownKindNeedsYouItem {
    const openedAt = new Date(
      Date.now() - props.minutesAgo * 60_000,
    ).toISOString();
    if (props.name === 'future-kind') {
      return {
        id: 'b0000000-0000-4000-8000-000000000016',
        kind: 'future_kind',
        openedAt,
        resolvedAt: null,
      };
    }
    const pending = props.name === 'artifact-card-pending';
    return {
      id: `b0000000-0000-4000-8000-0000000000${pending ? '15' : '14'}`,
      kind: 'artifact_to_look_at',
      artifactId: pending
        ? libraryArtifactIds.notes
        : libraryArtifactIds.settings,
      title: pending ? 'Release notes' : 'Settings page',
      thumbnailUrl: pending ? null : thumbnail,
      agentName: 'juniper',
      openedAt,
      resolvedAt: null,
    };
  }
}
