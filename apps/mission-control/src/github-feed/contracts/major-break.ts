/** A workflow of a repository, as the person watches it. */
export interface WatchedWorkflow {
  repository: string;
  workflow: string;
}

/** A watched workflow whose latest failing run on its repository's default branch has not been followed by a passing one. */
export interface BrokenWorkflow extends WatchedWorkflow {
  branch: string;
  runNumber: number;
  runUrl: string;
  /** When that run last changed, so a failure nobody has run since can be told from one that keeps failing. */
  ranAt: Date;
}

/** A major break the person has open: the failing run that opened it. */
export interface OpenMajorBreak extends WatchedWorkflow {
  branch: string;
  runNumber: number;
  runUrl: string;
}

/** A workflow whose run on the head of its repository's default branch passed, as one read found it. */
export interface PassedWorkflow {
  repositoryNodeId: string;
  workflowName: string;
}
