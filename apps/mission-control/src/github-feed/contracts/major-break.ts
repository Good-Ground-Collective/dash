/** A workflow of a repository, as the person watches it. */
export interface WatchedWorkflow {
  repository: string;
  workflow: string;
}

/** A watched workflow whose latest run on its repository's default branch failed. */
export interface BrokenWorkflow extends WatchedWorkflow {
  branch: string;
  runNumber: number;
  runUrl: string;
}

/** A workflow whose run on the head of its repository's default branch passed, as one read found it. */
export interface PassedWorkflow {
  repositoryNodeId: string;
  workflowName: string;
}
