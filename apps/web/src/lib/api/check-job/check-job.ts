import { z } from 'zod';
import {
  MissionControlEndpoint,
  missionControlBaseUrlSchema,
} from '#lib/api/mission-control-endpoint.ts';

const stepSchema = z.object({
  number: z.number(),
  name: z.string(),
  conclusion: z.string().nullable(),
  durationSeconds: z.number().nullable(),
});
export const checkJobReportSchema = z.object({
  jobName: z.string(),
  jobUrl: z.url(),
  runNumber: z.number(),
  runUrl: z.url(),
  branch: z.string().nullable(),
  headSha: z.string(),
  commitMessage: z.string().nullable(),
  conclusion: z.string().nullable().default(null),
  startedAt: z.string().nullable(),
  steps: z.array(stepSchema),
  failingStep: z
    .object({
      number: z.number(),
      name: z.string(),
      logTail: z.array(z.string()).nullable(),
    })
    .nullable(),
});
export type CheckJobReport = z.infer<typeof checkJobReportSchema>;
const propsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export interface CheckJobReads {
  get(jobId: number): Promise<CheckJobReport>;
}

/** Reads a job on demand, using the viewer's session. */
export class HttpCheckJob implements CheckJobReads {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof propsSchema>) {
    const valid = propsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async get(jobId: number): Promise<CheckJobReport> {
    const id = z.int().positive().parse(jobId);
    const path = `integrations/github/check-jobs/${id}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    return this.endpoint.read({ path, response, schema: checkJobReportSchema });
  }
}
