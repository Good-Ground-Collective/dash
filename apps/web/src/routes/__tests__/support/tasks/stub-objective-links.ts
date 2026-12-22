const objectivePath = /^\/objectives\/(?<id>[^/]+)\/tasks$/u;

/** Which objective each of the stub's threads is linked to, and the route that lists an objective's threads. */
export class StubObjectiveLinks {
  private links = new Map<string, string>();

  reset(): void {
    this.links = new Map();
  }

  link(props: { threadId: string; objectiveId: string | undefined }): void {
    if (props.objectiveId !== undefined) {
      this.links.set(props.threadId, props.objectiveId);
    }
  }

  /** The objective the thread is linked to, or `null` for a one-off question. */
  of(threadId: string): string | null {
    return this.links.get(threadId) ?? null;
  }

  /** The threads linked to the objective, newest first. */
  threadsOf<T extends { id: string; createdAt: string }>(props: {
    objectiveId: string;
    threads: T[];
  }): T[] {
    return props.threads
      .filter((thread) => this.of(thread.id) === props.objectiveId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** The objective a `GET /objectives/:id/tasks` path names, or `null` for any other path. */
  static objectiveIn(pathname: string): string | null {
    const id = objectivePath.exec(pathname)?.groups?.['id'];
    return id === undefined ? null : decodeURIComponent(id);
  }
}
