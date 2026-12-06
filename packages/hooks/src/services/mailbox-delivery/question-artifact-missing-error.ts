/** An `agent.question` names an artifact that was rejected locally or that Mission Control lacks and no waiting envelope will supply. The relay renames it aside rather than retry it forever. */
export class QuestionArtifactMissingError extends Error {
  override name = 'QuestionArtifactMissingError';

  constructor(props: { file: string; movedTo: string; artifactIds: string[] }) {
    super(
      `${props.file} names artifacts that will never arrive (${props.artifactIds.join(', ')}); moving it to ${props.movedTo}`,
    );
  }
}
