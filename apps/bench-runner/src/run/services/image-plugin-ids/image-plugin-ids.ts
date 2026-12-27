/** The ids Claude Code gives the plugins a boxed run loads by path from the image. */
export interface ImagePluginIds {
  /** Without its heartbeats Dash cannot follow a run, so a boxed run always turns this on. */
  readonly heartbeats: string;
  /** The id of the image's copy of a plugin named as name@marketplace. */
  twinOf(id: string): string;
}
