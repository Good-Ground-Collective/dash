/** The kinds of work a bench's daemon says it can run, how it runs a chat, and what it runs on. */
export interface ReportedCapabilities {
  chat: boolean;
  /** Tasks that run as an agent, with that agent's credentials. */
  agents: boolean;
  /** Tasks with no agent, run on their starter's own credentials. */
  personal: boolean;
  /** Chats run with the model and effort their assignment names. */
  chatSettings: boolean;
  /** The bench's `os.name`, or `null` when it never reported one. */
  os: string | null;
}
