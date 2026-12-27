/** Dash's own values for one initiative or epic, as `PATCH /objectives/:id/overlay` keeps them. */
export interface StubOverlay {
  parked: boolean;
  manualProgress: number | null;
  priority: string | null;
  dueDate: string | null;
}

/** The six Dash stages of a status. */
export type StubStage =
  'todo' | 'doing' | 'review' | 'verification' | 'done' | 'wont_do';

/** A task of an epic, in the epic's order. */
export interface StubTask {
  title: string;
  url?: string;
  closed?: boolean;
  /** The tracker's own status name. “To do” or “Done” when left out, by `closed`. */
  status?: string;
  /** The Dash stage of `status`. To do or Done when left out, by `closed`. */
  stage?: StubStage;
  assignees?: string[];
}

/** An initiative or epic as the tracker has it, before Dash's overlay. */
export interface StubObjective {
  id: string;
  title: string;
  url: string;
  closed: boolean;
  priority: string | null;
  dueDate: string | null;
  progress: {
    done: number;
    total: number;
    review?: number;
    doing?: number;
  } | null;
  update: {
    kind: string;
    actor: string;
    minutes: number;
    ticket: string;
  } | null;
  next: string | null;
  tasks?: StubTask[];
  /** The issue number of the epic's first task; the next ones follow it. */
  firstTaskIssue?: number;
  hints: string[];
  dueAfterInitiative?: boolean;
  epics?: StubObjective[];
  /** The tracker the item comes from; GitHub when left out. */
  provider?: 'jira';
}

/** The stage the person’s mapping gives an open task’s status, or the task’s own stage when the mapping has none. */
export type TaskRestager = (task: {
  statusName: string;
  stage: StubStage;
}) => StubStage;
