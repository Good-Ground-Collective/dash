/** An overlay whose objective left the trackers, with what Dash last knew of it. */
export interface OrphanedOverlay {
  userId: string;
  nodeId: string;
  title: string | null;
}
