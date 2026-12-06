import { ResponseHeaders } from '@dash/artifact-origin/response-headers';
import { z } from 'zod';

import type { RendererSettings } from '#src/rendering/definitions/config/renderer-config.ts';
import type { PageRenderer } from '#src/rendering/services/page-renderer/page-renderer.ts';
import { ChromiumPageRenderer } from '#src/rendering/services/page-renderer/chromium-page-renderer.ts';
import { FramedPageDocuments } from '#src/rendering/services/page-documents/framed-page-documents.ts';
import type { RenderLoop } from '#src/rendering/services/render-loop/render-loop.ts';
import { PollingRenderLoop } from '#src/rendering/services/render-loop/polling-render-loop.ts';
import { MissionControlRenderJobs } from '#src/rendering/services/render-jobs/mission-control-render-jobs.ts';

/** Only framing is limited by the origin, and a thumbnail is drawn as a page of its own, so this never matches a real site. */
const framingOrigin = 'https://dash.invalid';

const renderingModulePropsSchema = z.object({
  loop: z.custom<RenderLoop>(),
  renderer: z.custom<PageRenderer>(),
});

/**
 * Draws agents' artifacts for Mission Control. It asks Mission Control for a render with its own key, draws the variant in headless Chromium at the width asked with the network blocked (Markdown and Mermaid inside the artifact origin's frame, in the default theme in light mode), and reports the page's overflow and a PNG of the viewport, or why the page could not be drawn. It listens on no port: Mission Control never calls it.
 */
export class RenderingModule {
  private readonly props: z.output<typeof renderingModulePropsSchema>;

  constructor(input: z.input<typeof renderingModulePropsSchema>) {
    this.props = renderingModulePropsSchema.parse(input);
  }

  /** Draws jobs until `signal` aborts, then closes the browser. */
  async run(signal: AbortSignal): Promise<void> {
    try {
      await this.props.loop.run(signal);
    } finally {
      await this.props.renderer.close();
    }
  }

  /** Wires the module from the environment's settings. */
  static on(props: { settings: RendererSettings }): RenderingModule {
    const { settings } = props;
    const renderer = new ChromiumPageRenderer({
      headers: new ResponseHeaders({ webOrigin: framingOrigin }),
      loadTimeoutMilliseconds: settings.loadTimeoutMilliseconds,
    });
    return new RenderingModule({
      renderer,
      loop: new PollingRenderLoop({
        jobs: new MissionControlRenderJobs(settings.missionControl),
        documents: FramedPageDocuments.fromBuiltOrigin(),
        renderer,
        pollIntervalMilliseconds: settings.pollIntervalMilliseconds,
      }),
    });
  }
}
