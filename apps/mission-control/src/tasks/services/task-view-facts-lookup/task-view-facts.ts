/** What a person is told about their tasks beyond what each task stores. */
export interface TaskViewFacts {
  /** The names of the agents the tasks run as, by agent id. */
  agentNames: ReadonlyMap<string, string>;
  /** The ids of the queued tasks whose bench's daemon does not report that it can run them: agent work for a task with an agent, personal work for one without, and chats too for a chat. */
  waitingForBench: ReadonlySet<string>;
  /** The ids of the queued tasks whose starter has no usable Claude token to run them on. */
  waitingForClaudeToken: ReadonlySet<string>;
}
