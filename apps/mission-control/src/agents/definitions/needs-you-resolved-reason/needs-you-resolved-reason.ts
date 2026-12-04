/**
 * Why an agent item stopped waiting on a person: the agent left needs-input (`answered`), its
 * session ended, a lost session sent a heartbeat again (`resumed`), the watchdog marked the
 * session lost, or the person dismissed the lost agent. Items closed before Dash recorded
 * this have none.
 */
export const needsYouResolvedReasons = [
  'answered',
  'session_ended',
  'resumed',
  'session_lost',
  'dismissed',
] as const;

export type NeedsYouResolvedReason = (typeof needsYouResolvedReasons)[number];
