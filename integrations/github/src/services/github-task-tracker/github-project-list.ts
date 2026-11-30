import type { GithubProject } from '#src/contracts/github-tracker-response.ts';
import type { EpicPages } from '#src/services/github-task-tracker/github-epic-pages.ts';

/** The Projects one read covers, and where their epics come from. */
export interface ProjectList {
  projects: GithubProject[];
  truncated: boolean;
  pages: EpicPages;
}
