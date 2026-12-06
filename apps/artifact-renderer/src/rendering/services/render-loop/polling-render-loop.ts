import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import type {
  RenderJob,
  RenderResult,
} from '#src/rendering/contracts/render-job.ts';
import { renderViewports } from '#src/rendering/definitions/render-viewports/render-viewports.ts';
import { PageRenderFailedError } from '#src/rendering/errors.ts';
import type { PageDocuments } from '#src/rendering/services/page-documents/page-documents.ts';
import type { PageRenderer } from '#src/rendering/services/page-renderer/page-renderer.ts';
import type { RenderJobs } from '#src/rendering/services/render-jobs/render-jobs.ts';
import type { RenderLoop } from '#src/rendering/services/render-loop/render-loop.ts';

const pollingRenderLoopPropsSchema = z.object({
  jobs: z.custom<RenderJobs>(),
  documents: z.custom<PageDocuments>(),
  renderer: z.custom<PageRenderer>(),
  pollIntervalMilliseconds: z.number().int().min(1),
  log: z
    .custom<(message: string) => void>()
    .default(() => (message: string) => {
      console.warn(message);
    })
    .describe('Where problems that are not the page’s are written.'),
});

/** Takes a job from Mission Control, draws its page, and reports what came of it. A page that cannot be drawn is reported as failed with why. A problem that is not the page's, such as Mission Control or the browser being unavailable, is logged and the job is left unreported, so Mission Control hands it out again once its claim goes stale. */
export class PollingRenderLoop implements RenderLoop {
  private readonly props: z.output<typeof pollingRenderLoopPropsSchema>;

  constructor(props: z.input<typeof pollingRenderLoopPropsSchema>) {
    this.props = pollingRenderLoopPropsSchema.parse(props);
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const worked = await this.once();
      if (!worked) {
        await sleep(this.props.pollIntervalMilliseconds, undefined, {
          signal,
        }).catch(() => undefined);
      }
    }
  }

  /** Claims one job and answers it. True when a job was drawn or reported, false when none was waiting or something outside the page went wrong. */
  private async once(): Promise<boolean> {
    let job: RenderJob | null;
    try {
      job = await this.props.jobs.claim();
    } catch (error) {
      this.props.log(`Could not claim a render: ${String(error)}`);
      return false;
    }
    if (job === null) {
      return false;
    }

    try {
      const result = await this.draw(job);
      await this.props.jobs.report({ id: job.id, result });
      return true;
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined;
      const because = cause === undefined ? '' : ` (${String(cause)})`;
      this.props.log(
        `Render ${job.id} was left unreported: ${String(error)}${because}`,
      );
      return false;
    }
  }

  private async draw(job: RenderJob): Promise<RenderResult> {
    try {
      const document = this.props.documents.of({
        content: Buffer.from(job.content, 'base64'),
        mediaType: job.mediaType,
        width: renderViewports[job.width].width,
      });
      const drawn = await this.props.renderer.render({
        html: document.html,
        width: job.width,
        drawsDiagrams: document.drawsDiagrams,
      });
      return {
        outcome: 'rendered',
        overflowPx: drawn.overflowPx,
        png: Buffer.from(drawn.png).toString('base64'),
      };
    } catch (error) {
      if (error instanceof PageRenderFailedError) {
        return { outcome: 'failed', message: error.message };
      }
      throw error;
    }
  }
}
