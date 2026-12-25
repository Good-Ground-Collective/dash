import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpMissionRunControlsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpMissionRunControlsProps = z.input<
  typeof httpMissionRunControlsPropsSchema
>;

/**
 * The owner's pause, resume and stop of a mission's task. Failures are `MissionControlError`s:
 * 404 for a task that is not theirs, 409 for one that runs no mission or has ended.
 */
export interface MissionRunControlsClient {
  pause(props: { taskId: string }): Promise<void>;
  resume(props: { taskId: string }): Promise<void>;
  stop(props: { taskId: string }): Promise<void>;
}

/** Calls Mission Control's mission controls with credentials, from the web server. */
export class HttpMissionRunControls implements MissionRunControlsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpMissionRunControlsProps) {
    const valid = httpMissionRunControlsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  pause(props: { taskId: string }): Promise<void> {
    return this.send({ taskId: props.taskId, control: 'pause' });
  }

  resume(props: { taskId: string }): Promise<void> {
    return this.send({ taskId: props.taskId, control: 'resume' });
  }

  stop(props: { taskId: string }): Promise<void> {
    return this.send({ taskId: props.taskId, control: 'stop' });
  }

  private async send(props: {
    taskId: string;
    control: 'pause' | 'resume' | 'stop';
  }): Promise<void> {
    const path = `api/tasks/${encodeURIComponent(props.taskId)}/${props.control}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    await this.endpoint.readNoContent({ path, response });
  }
}
