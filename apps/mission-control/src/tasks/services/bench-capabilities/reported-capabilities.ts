/** The kinds of work a bench's daemon says it can run. */
export interface ReportedCapabilities {
  chat: boolean;
  /** Tasks that run as an agent, with that agent's credentials. */
  agents: boolean;
}
