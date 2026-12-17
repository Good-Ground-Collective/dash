import type {
  ArtifactRenderRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';

/** The thumbnail URL of a variant at each width it has one. */
export type ArtifactThumbnails = { [Width in ArtifactWidth]?: string };

/** Where a browser fetches a thumbnail, which the artifact origin serves under its content hash. */
export class ArtifactThumbnailUrls {
  static of(props: { origin: string; sha256: string }): string {
    return `${props.origin}/t/${props.sha256}.png`;
  }

  /** The thumbnails of the renders that finished with one, by width, under `origin`. A render that failed or has no thumbnail yet is left out, and so is every render while `origin` is null. */
  static ofRenders(props: {
    origin: string | null;
    renders: ArtifactRenderRecord[];
  }): ArtifactThumbnails {
    const thumbnails: ArtifactThumbnails = {};
    if (props.origin === null) {
      return thumbnails;
    }
    for (const render of props.renders) {
      if (render.status === 'ok' && render.thumbnailSha256 !== null) {
        thumbnails[render.width] = ArtifactThumbnailUrls.of({
          origin: props.origin,
          sha256: render.thumbnailSha256,
        });
      }
    }
    return thumbnails;
  }
}
