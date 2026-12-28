import { z } from 'zod';
import type { StubBench } from '#support/tasks/stub-task-benches.ts';

const questionBodySchema = z.object({
  question: z.string(),
  benchId: z.string().optional(),
  objectiveId: z.string().optional(),
  network: z.literal('local').optional(),
});

export interface StubQuestionRefusal {
  status: number;
  body: object;
}

export interface StubQuestion {
  question: string;
  benchId: string;
  benchName: string;
  objectiveId: string | undefined;
  /** Absent for the internet alone, as a Mission Control that predates the setting answers. */
  network?: 'local';
}

/** What Mission Control makes of a posted question: the refusal it answers with, or the question, the bench to run it on and the objective it is linked to. */
export class StubTaskQuestion {
  static read(props: {
    body: string;
    benches: StubBench[];
    defaultBenchId: string | null;
  }): StubQuestionRefusal | StubQuestion {
    const parsed = questionBodySchema.safeParse(JSON.parse(props.body || '{}'));
    const question = parsed.success ? parsed.data.question.trim() : '';
    if (!parsed.success || question === '' || question.length > 4000) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    const benchId = parsed.data.benchId ?? props.defaultBenchId;
    if (benchId === null) {
      return { status: 422, body: { code: 'TASK_NO_BENCH' } };
    }
    const bench = props.benches.find(
      (candidate) => candidate.benchId === benchId,
    );
    if (bench === undefined) {
      return { status: 404, body: { code: 'TASK_NOT_FOUND' } };
    }
    if (!bench.allowed) {
      return { status: 422, body: { code: 'TASK_BENCH_NOT_PAIRED' } };
    }
    const { network, objectiveId } = parsed.data;
    const read = { question, benchId, benchName: bench.name, objectiveId };
    return network === undefined ? read : { ...read, network };
  }
}
