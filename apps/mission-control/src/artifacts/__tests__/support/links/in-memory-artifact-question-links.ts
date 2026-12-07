/** Which questions each artifact is attached to, and which of those questions are closed, as the `artifact_question` table and the question's status record them in Postgres. */
export class InMemoryArtifactQuestionLinks {
  private readonly links: { artifactId: string; questionId: string }[] = [];
  private readonly closed = new Set<string>();

  attach(artifactId: string, questionId: string): void {
    if (!this.questionIdsOf(artifactId).includes(questionId)) {
      this.links.push({ artifactId, questionId });
    }
  }

  /** The questions the artifact is attached to, oldest link first. */
  questionIdsOf(artifactId: string): string[] {
    return this.links
      .filter((link) => link.artifactId === artifactId)
      .map((link) => link.questionId);
  }

  close(questionId: string): void {
    this.closed.add(questionId);
  }

  /** The newest question the artifact is attached to that is still open, or null. */
  openQuestionOf(artifactId: string): string | null {
    return (
      this.questionIdsOf(artifactId)
        .filter((id) => !this.closed.has(id))
        .at(-1) ?? null
    );
  }
}
