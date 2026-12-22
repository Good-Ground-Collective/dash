/** The page's data, by what it takes to read it again. */
export class TaskThreadDependencies {
  /** The thread, its tasks, the benches and the chat task: what a state change touches. */
  static readonly THREAD = 'app:task-thread';
  /** A chat's stored lines. Once the page has them the chat follows them live, so a state change never reads them again. */
  static readonly TRANSCRIPT = 'app:task-transcript';
}
