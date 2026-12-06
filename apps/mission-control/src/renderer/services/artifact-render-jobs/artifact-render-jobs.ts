import type {
  RenderJob,
  RenderResult,
} from '#src/renderer/contracts/render-job.ts';

export interface ArtifactRenderJobs {
  /** The oldest render waiting, with the variant's bytes, or null when none is. It is held for two minutes, after which another claim may take it. A render whose content is gone is failed and skipped. */
  claim(): Promise<RenderJob | null>;
  /** Takes what the renderer made of a job. A drawn page ends the render with its overflow and thumbnail. A failure puts the job back for another try, until the third attempt fails for good. Then the version is settled if that was its last render. A job already ended is left as it is. Throws `RenderNotFoundError` for an id that is no render. */
  report(props: { id: string; result: RenderResult }): Promise<void>;
  /** Fails the renders that were claimed three times and went quiet each time, which nothing will claim again, and settles their versions. Answers how many it failed. */
  sweep(props: { now: Date }): Promise<number>;
}
