import type { GithubJobStep } from '#src/contracts/github-check/github-job-response.ts';

export interface LogLine {
  time: number | null;
  text: string;
}

export type StepTimes = {
  step: Pick<GithubJobStep, 'startedAt' | 'completedAt'>;
  previousStep?: Pick<GithubJobStep, 'completedAt'> | undefined;
  nextStep?: Pick<GithubJobStep, 'startedAt'> | undefined;
};

export type NamedSteps = {
  step: Pick<GithubJobStep, 'name' | 'startedAt' | 'completedAt'>;
  previousStep?: Pick<GithubJobStep, 'name' | 'completedAt'> | undefined;
  nextStep?: Pick<GithubJobStep, 'name' | 'startedAt'> | undefined;
};
