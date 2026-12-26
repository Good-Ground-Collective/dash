/** The objective page's data, by what it takes to read it again. */
export class ObjectivePageDependencies {
  /** The objective, its mission, notes and the mission chat's task: what a live event touches. */
  static readonly DETAIL = 'app:objective-detail';
  /** The mission chat's stored lines. Once the page has them the chat follows them live. */
  static readonly MISSION_TRANSCRIPT = 'app:objective-mission-transcript';
}
