import type { ObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import type {
  MissionReadiness,
  MissionReadinessCheck,
  PreparationChat,
  StartedMission,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';

/** Mission Control answering each readiness question only when a case says so. */
export class HeldStarts implements ObjectiveMissionStarts {
  readonly questions: PromiseWithResolvers<MissionReadiness>[] = [];

  missionReadiness(): Promise<MissionReadiness> {
    const question = Promise.withResolvers<MissionReadiness>();
    this.questions.push(question);
    return question.promise;
  }

  startMission(): Promise<StartedMission> {
    return Promise.reject(new Error('a mission was started'));
  }

  prepare(): Promise<PreparationChat> {
    return Promise.reject(new Error('a preparation chat was started'));
  }

  answer(question: number, status: 'pass' | 'fail'): void {
    this.questions[question]?.resolve({
      ready: status === 'pass',
      checks: [{ id: 'github', status, detail: null }],
    });
  }

  /** Answers with a passing GitHub check, for an objective with `repository` or none. */
  answerRepository(question: number, repository: string | null = null): void {
    this.questions[question]?.resolve({
      ready: true,
      checks: [{ id: 'github', status: 'pass', detail: null }],
      preparation: {
        helps: false,
        available: true,
        repository,
        suggestedRepositories: ['orchard/app'],
      },
    });
  }

  answerTickets(
    question: number,
    status: MissionReadinessCheck['status'],
    helps?: boolean,
  ): void {
    this.questions[question]?.resolve({
      ready: status !== 'fail',
      checks: [{ id: 'breakdown', status, detail: null }],
      preparation: helps === undefined ? undefined : { helps },
    });
  }

  /** Answers with a `host` check, `warn` being a mission marked for a Mac host. */
  answerHost(
    question: number,
    status: 'pass' | 'warn' | 'fail',
    marked = 'acme/app#7',
  ): void {
    this.questions[question]?.resolve({
      ready: status !== 'fail',
      checks: [
        {
          id: 'host',
          status,
          detail:
            status === 'pass' ? null : `Marked for a Mac host: ${marked}.`,
        },
      ],
    });
  }
}
