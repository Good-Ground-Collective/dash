import type { Locator, Page } from '@playwright/test';
import { notesEpicId } from './notes-stub-items.ts';

/** The page of the epic the stub's notes are filed under. */
export const notesEpicPath = `/objectives/${notesEpicId}`;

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

  /** Starts the notes over, sets the viewport and opens `path`. */
  async open(props: {
    path: string;
    size: { width: number; height: number };
  }): Promise<void> {
    await this.post('/objectives/__stub/notes-reset');
    await this.page.setViewportSize(props.size);
    await this.page.goto(props.path);
  }

  async announceArrival(): Promise<void> {
    await this.post('/objectives/__stub/notes-arrived');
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
