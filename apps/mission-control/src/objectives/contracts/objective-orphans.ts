/** An overlay whose objective left the trackers, with what Dash last knew of it. */
export interface OrphanedOverlay {
  workspaceId: string;
  nodeId: string;
  title: string | null;
}
