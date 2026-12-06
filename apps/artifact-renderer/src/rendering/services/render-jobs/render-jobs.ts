import type {
  RenderJob,
  RenderResult,
} from '#src/rendering/contracts/render-job.ts';

export interface RenderJobs {
  /** The next render Mission Control has waiting, or null when there is none. Throws `MissionControlUnavailableError` when it cannot be asked. */
  claim(): Promise<RenderJob | null>;
  /** Tells Mission Control what became of a job. Throws `MissionControlUnavailableError` when it cannot be told. */
  report(props: { id: string; result: RenderResult }): Promise<void>;
}
