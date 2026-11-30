import { describe, expect, it, vi } from 'vitest';
import type { CiPanel, FailingCheckSet } from '#lib/github-feed/ci-types.ts';
import { ShellCheckInspectorSvelte } from '#lib/github-feed/check-modal/shell-check-inspector.svelte.ts';

class Samples {
  static opener(): HTMLElement & { focus: ReturnType<typeof vi.fn> } {
    // SAFETY: the inspector only calls focus() on an opener, which the stub provides; nothing else of the element is read.
    return Object.assign(Object.create(null) as HTMLElement, {
      focus: vi.fn(),
    });
  }

  static set(repoPanel: string | null): FailingCheckSet {
    return {
      checks: [
        {
          name: 'Deploy to Staging',
          repository: 'acme-labs/web',
          branch: 'main',
          headSha: 'def456',
          href: 'https://github.com/acme-labs/web/commit/def456/checks',
          jobId: null,
          description: null,
        },
      ],
      repoPanel,
    };
  }

  static panel(id: string): CiPanel {
    return {
      id,
      title: id,
      meta: '',
      empty: null,
      groups: [],
      note: '',
    };
  }
}

describe('ShellCheckInspectorSvelte', () => {
  it('opens nothing for a set with no checks', () => {
    const inspector = new ShellCheckInspectorSvelte();

    inspector.openChecks({ checks: [], repoPanel: null }, Samples.opener());

    expect(inspector.checks).toBeNull();
  });

  it('closes the modal and gives focus back to what opened it', async () => {
    const inspector = new ShellCheckInspectorSvelte();
    const opener = Samples.opener();

    inspector.openChecks(Samples.set(null), opener);
    expect(inspector.checks).not.toBeNull();
    await inspector.closeChecks();

    expect(inspector.checks).toBeNull();
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });

  it('swaps the modal for the repository panel, and closing the panel focuses what opened the modal', async () => {
    const inspector = new ShellCheckInspectorSvelte();
    const opener = Samples.opener();
    inspector.setPanelSource((id) => Samples.panel(id));

    inspector.openChecks(Samples.set('repo:x'), opener);
    inspector.showRepositoryChecks();

    expect(inspector.checks).toBeNull();
    expect(inspector.panel?.id).toBe('repo:x');
    await inspector.closePanel();
    expect(inspector.panel).toBeNull();
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });

  it('has no panel once the page that built them is gone', () => {
    const inspector = new ShellCheckInspectorSvelte();
    inspector.setPanelSource((id) => Samples.panel(id));
    inspector.openPanel('tile:watched', Samples.opener());
    expect(inspector.panel).not.toBeNull();

    inspector.setPanelSource(null);

    expect(inspector.panel).toBeNull();
  });

  it('closes everything without moving focus', () => {
    const inspector = new ShellCheckInspectorSvelte();
    const modalOpener = Samples.opener();
    const panelOpener = Samples.opener();
    inspector.setPanelSource((id) => Samples.panel(id));
    inspector.openPanel('tile:watched', panelOpener);
    inspector.openChecks(Samples.set(null), modalOpener);

    inspector.closeAll();

    expect(inspector.checks).toBeNull();
    expect(inspector.panel).toBeNull();
    expect(modalOpener.focus).not.toHaveBeenCalled();
    expect(panelOpener.focus).not.toHaveBeenCalled();
  });
});
