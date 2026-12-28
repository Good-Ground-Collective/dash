import type { Locator, Page } from '@playwright/test';
import { notesEpicId } from './notes-stub-items.ts';

/** The page of the epic the stub's notes are filed under. */
export const notesEpicPath = `/objectives/${notesEpicId}?tab=notes`;

/**
 * The Notes section of an Objective page, and the stub's notes behind it, as the person sees and
 * sets them.
 */
export class NotesPageDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  region(): Locator {
    return this.page.getByRole('region', { name: 'Notes' });
  }

  group(key: 'decision' | 'problem' | 'observation' | 'handoff'): Locator {
    return this.region().locator(`[data-group="${key}"]`);
  }

  note(noteId: string): Locator {
    return this.region().locator(`[data-note="${noteId}"]`);
  }

  /**
   * Starts the notes over, sets the viewport and opens `path`. With `notesUnavailable`, Mission
   * Control fails the first read of notes, which is the one the page makes.
   */
  async open(props: {
    path: string;
    size: { width: number; height: number };
    notesUnavailable?: boolean;
  }): Promise<void> {
    await this.reset();
    if (props.notesUnavailable === true) {
      await this.post('/objectives/__stub/notes-fail');
    }
    await this.page.setViewportSize(props.size);
    await this.page.goto(props.path);
  }

  /**
   * Waits until `page` has hydrated the area filter. A choice made before then changes the select
   * but submits nothing.
   */
  async filterReady(page: Page): Promise<void> {
    await page.locator('[data-part="notes-area-filter"][data-ready]').waitFor();
  }

  async reset(): Promise<void> {
    await this.post('/objectives/__stub/notes-reset');
  }

  async announceArrival(): Promise<void> {
    await this.post('/objectives/__stub/notes-arrived');
  }

  /** Publishes `mission.notes-changed` for `scope` without changing any note. */
  async announceChangeIn(scope: {
    repository: string;
    kind: string;
    id: string;
  }): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/notes-changed`,
      { data: scope },
    );
  }

  async horizontalOverflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  private async post(path: string): Promise<void> {
    await this.page.request.post(`${this.missionControl}${path}`);
  }
}
