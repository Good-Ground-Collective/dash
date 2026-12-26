/** Where the Decisions panel sits on the page, for whatever jumps to it. */
export class MissionDecisionsAnchor {
  static readonly PANEL_ID = 'mission-decisions';
  static readonly HEADING_ID = 'mission-decisions-heading';

  /** Scrolls to the panel and focuses its heading. */
  static reveal(page: Pick<Document, 'getElementById'>): void {
    const heading = page.getElementById(MissionDecisionsAnchor.HEADING_ID);
    page
      .getElementById(MissionDecisionsAnchor.PANEL_ID)
      ?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }
}
