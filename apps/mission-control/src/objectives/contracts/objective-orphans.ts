/** An overlay whose objective left the trackers, with what Dash last knew of it. */
export interface OrphanedOverlay {
  userId: string;
  nodeId: string;
  title: string | null;
}

/** An overlay whose objective was reported again, so it is no longer an orphan. */
export interface RestoredOverlay {
  userId: string;
  nodeId: string;
}
