/** What the hook needs to report a prompt that went back to the terminal undecided. */
export interface PermissionFallback {
  /** Starts the relay, so the withdrawal and the heartbeat reach Dash. */
  startRelay: () => void;
}
