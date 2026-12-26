/** Which questions each artifact is linked to, the order the questions were opened in and which of them are closed, as the `artifact_question` table and the question rows record them in Postgres. */
export class InMemoryArtifactQuestionLinks {
  private readonly links: { artifactId: string; questionId: string }[] = [];
  private readonly opened: string[] = [];
  private readonly closed = new Set<string>();

  link(artifactId: string, questionId: string): void {
    if (!this.questionIdsOf(artifactId).includes(questionId)) {
      this.links.push({ artifactId, questionId });
    }
  }

  /** The questions the artifact is linked to, oldest link first. */
  questionIdsOf(artifactId: string): string[] {
    return this.links
      .filter((link) => link.artifactId === artifactId)
      .map((link) => link.questionId);
  }

  /** Whether the artifact is linked to any of the questions. */
  anyOf(artifactId: string, questionIds: readonly string[]): boolean {
    return this.questionIdsOf(artifactId).some((id) =>
      questionIds.includes(id),
    );
  }

  open(questionId: string): void {
    this.opened.push(questionId);
  }

  close(questionId: string): void {
    this.closed.add(questionId);
  }

  /** The question the artifact is linked to that is open and was opened most recently, or null. */
  openQuestionOf(artifactId: string): string | null {
    const open = this.questionIdsOf(artifactId).filter(
      (id) => !this.closed.has(id),
    );
    return (
      open.sort(
        (left, right) => this.opened.indexOf(right) - this.opened.indexOf(left),
      )[0] ?? null
    );
  }
}
