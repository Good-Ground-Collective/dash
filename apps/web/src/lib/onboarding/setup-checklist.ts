import type { SetupChecklistReport } from '#lib/api/mission-control.ts';
import { connectGithubPath } from '#lib/auth/onboarding-route.ts';
import { createProjectHelpUrl } from '#lib/objectives/objectives-view.ts';

/** One row of the card, in the words home shows. */
export interface SetupChecklistRow {
  id: string;
  title: string;
  body: string;
  action: { label: string; href: string };
  done: boolean;
}

interface RowCopy {
  title: string;
  body: string;
  action: { label: string; href: string };
}

/** The copy for each item Mission Control reports, by id. Unknown ids are left out, so a newer Mission Control can add items first. */
const copy: ReadonlyMap<string, RowCopy> = new Map([
  [
    'connectGitHub',
    {
      title: 'Connect GitHub',
      body: 'Choose which accounts Dash can read. Dash reads through the app and posts the reviews you submit.',
      action: { label: 'Connect GitHub', href: connectGithubPath },
    },
  ],
  [
    'createInitiative',
    {
      title: 'Create your first initiative',
      body: 'Make a GitHub Project. Issues labelled epic become epics, and their sub-issues track progress.',
      action: { label: 'Create a Project', href: createProjectHelpUrl },
    },
  ],
]);

/** The “Finish setting up” card on home: its rows, how many are done, and whether it shows at all. */
export class SetupChecklist {
  readonly rows: readonly SetupChecklistRow[];

  constructor(props: { report: SetupChecklistReport }) {
    this.rows = props.report.items.flatMap((item) => {
      const words = copy.get(item.id);
      return words === undefined ? [] : [{ ...words, ...item }];
    });
  }

  get doneCount(): number {
    return this.rows.filter((row) => row.done).length;
  }

  /** “0 of 1 done”. */
  get progress(): string {
    return `${this.doneCount} of ${this.rows.length} done`;
  }

  get visible(): boolean {
    return this.doneCount < this.rows.length;
  }

  /** The card for a report, or `null` when there's nothing left to do or Mission Control couldn't say. Without `manageConnections` the person isn't asked to connect anything. */
  static from(
    report: SetupChecklistReport | null,
    props: { manageConnections: boolean },
  ): SetupChecklist | null {
    if (report === null) return null;
    const items = report.items.filter(
      ({ id }) => props.manageConnections || id !== 'connectGitHub',
    );
    const checklist = new SetupChecklist({ report: { ...report, items } });
    return checklist.visible ? checklist : null;
  }
}
