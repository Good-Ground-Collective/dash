import { ObjectivesItems, type StubOverlay } from './objectives-items.ts';

export interface StubOrphan {
  title: string | null;
  kept: boolean;
  overlay: StubOverlay;
}

/**
 * The orphaned objectives `ObjectivesStub` serves: `POST /objectives/__stub/orphan?id=…&title=…` adds one
 * holding a parked, P2 overlay, `POST /objectives/__stub/vanish?id=…` drops one without the page knowing.
 */
export class ObjectivesOrphansStub {
  private orphans = new Map<string, StubOrphan>();

  reset(): void {
    this.orphans = new Map();
  }

  get(id: string): StubOrphan | undefined {
    return this.orphans.get(id);
  }

  delete(id: string): void {
    this.orphans.delete(id);
  }

  /** The stub's answer when `url` is one of the hooks, `null` for any other. */
  hook(url: URL): { status: number; body: object } | null {
    const id = url.searchParams.get('id') ?? '';
    if (url.pathname === '/objectives/__stub/orphan') {
      this.orphans.set(id, {
        title: url.searchParams.get('title'),
        kept: false,
        overlay: {
          parked: true,
          manualProgress: null,
          priority: 'P2',
          dueDate: null,
        },
      });
    } else if (url.pathname === '/objectives/__stub/vanish') {
      this.orphans.delete(id);
    } else {
      return null;
    }
    return { status: 200, body: { orphans: [...this.orphans.keys()] } };
  }

  list() {
    return [...this.orphans].map(([id, orphan]) => ({
      id,
      kind: orphan.title === null ? null : 'initiative',
      title: orphan.title,
      url:
        orphan.title === null
          ? null
          : 'https://github.com/orgs/acme-labs/projects/9',
      orphanedAt: ObjectivesItems.ago(60 * 24),
      kept: orphan.kept,
      overlay: orphan.overlay,
    }));
  }
}
