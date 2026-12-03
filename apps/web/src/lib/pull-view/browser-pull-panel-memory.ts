import { z } from 'zod';

export const pullPanelIdSchema = z.enum([
  'description',
  'linkedTicket',
  'checks',
  'conversation',
  'reviewers',
]);

export type PullPanelId = z.infer<typeof pullPanelIdSchema>;

const collapsedKey = 'dash.pull-view.collapsed-panels';
const openedKey = 'dash.pull-view.opened-pulls';
const maxRememberedPulls = 500;

const storedListSchema = <Item extends z.ZodType>(item: Item) =>
  z.string().transform((raw, context): z.output<Item>[] => {
    const parsed = z.array(item).safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
    context.addIssue({ code: 'custom', message: 'Not a stored list' });
    return z.NEVER;
  });

/**
 * Remembers, in this browser, which pull request panels a person collapsed and which pull
 * requests they have opened before. Storage can be missing, full or blocked, and the pull
 * request page must still work, so a failed read means nothing is collapsed and nothing was
 * opened, and a failed write is dropped.
 */
export class BrowserPullPanelMemory {
  collapsedPanels(): PullPanelId[] {
    return this.read(collapsedKey, pullPanelIdSchema);
  }

  setCollapsed(props: { panel: PullPanelId; collapsed: boolean }): void {
    const others = this.collapsedPanels().filter(
      (panel) => panel !== props.panel,
    );
    this.write(
      collapsedKey,
      props.collapsed ? [...others, props.panel] : others,
    );
  }

  hasOpened(pullId: string): boolean {
    return this.read(openedKey, z.string()).includes(pullId);
  }

  markOpened(pullId: string): void {
    const others = this.read(openedKey, z.string()).filter(
      (opened) => opened !== pullId,
    );
    this.write(openedKey, [...others, pullId].slice(-maxRememberedPulls));
  }

  private read<Item extends z.ZodType>(
    key: string,
    item: Item,
  ): z.output<Item>[] {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return [];
      const parsed = storedListSchema(item).safeParse(raw);
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  }

  private write(key: string, values: string[]): void {
    try {
      localStorage.setItem(key, JSON.stringify(values));
    } catch {
      return;
    }
  }
}
