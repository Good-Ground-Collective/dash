/** What the runner learned from the SDK while the query ran. */
export interface SessionFacts {
  sessionId: string | undefined;
  pluginErrors: { plugin: string; message: string }[];
}
