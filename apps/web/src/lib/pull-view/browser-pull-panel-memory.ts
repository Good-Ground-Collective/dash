import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';

export const pullPanelIdSchema = z.enum([
  'description',
  'readTheseLines',
  'linkedTicket',
  'checks',
  'conversation',
  'reviewers',
]);

export type PullPanelId = z.infer<typeof pullPanelIdSchema>;

const maxRememberedPulls = 500;

/**
 * Remembers, in this browser, which pull request panels a person collapsed and which pull
 * requests they have opened before. Storage can be missing, full or blocked, and the pull
 * request page must still work, so a failed read means nothing is collapsed and nothing was
 * opened, and a failed write is dropped.
 */
export class BrowserPullPanelMemory {
  private readonly collapsed = new BrowserStoredList({
    key: 'dash.pull-view.collapsed-panels',
    item: pullPanelIdSchema,
  });
  private readonly opened = new BrowserStoredList({
    key: 'dash.pull-view.opened-pulls',
    item: z.string(),
  });

  collapsedPanels(): PullPanelId[] {
    return this.collapsed.read();
  }

  setCollapsed(props: { panel: PullPanelId; collapsed: boolean }): void {
    const others = this.collapsedPanels().filter(
      (panel) => panel !== props.panel,
    );
    this.collapsed.write(props.collapsed ? [...others, props.panel] : others);
  }

  hasOpened(pullId: string): boolean {
    return this.opened.read().includes(pullId);
  }

  markOpened(pullId: string): void {
    const others = this.opened.read().filter((opened) => opened !== pullId);
    this.opened.write([...others, pullId].slice(-maxRememberedPulls));
  }
}
