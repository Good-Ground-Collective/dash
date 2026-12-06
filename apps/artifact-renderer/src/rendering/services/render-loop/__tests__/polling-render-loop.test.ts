import { describe, expect, it } from 'vitest';

import type {
  RenderJob,
  RenderResult,
} from '#src/rendering/contracts/render-job.ts';
import {
  BrowserUnavailableError,
  MissionControlUnavailableError,
  PageRenderFailedError,
} from '#src/rendering/errors.ts';
import type {
  PageDocument,
  PageDocuments,
} from '#src/rendering/services/page-documents/page-documents.ts';
import type {
  PageRender,
  PageRenderer,
} from '#src/rendering/services/page-renderer/page-renderer.ts';
import type { RenderJobs } from '#src/rendering/services/render-jobs/render-jobs.ts';
import { PollingRenderLoop } from '#src/rendering/services/render-loop/polling-render-loop.ts';

const job: RenderJob = {
  id: '10000000-0000-4000-8000-000000000001',
  versionId: '20000000-0000-4000-8000-000000000001',
  variantKey: 'a',
  mediaType: 'text/html',
  width: 'wide',
  content: Buffer.from('<p>hello</p>').toString('base64'),
};

class ScriptedJobs implements RenderJobs {
  readonly reported: { id: string; result: RenderResult }[] = [];
  readonly abort = new AbortController();
  private readonly queue: (RenderJob | Error | null)[];

  constructor(queue: (RenderJob | Error | null)[]) {
    this.queue = queue;
  }

  async claim(): Promise<RenderJob | null> {
    const next = this.queue.shift();
    if (this.queue.length === 0) {
      this.abort.abort();
    }
    if (next instanceof Error) {
      throw next;
    }
    return next ?? null;
  }

  async report(props: { id: string; result: RenderResult }): Promise<void> {
    this.reported.push(props);
  }
}

class ScriptedDocuments implements PageDocuments {
  readonly asked: { text: string; mediaType: string; width: number }[] = [];

  of(props: {
    content: Uint8Array;
    mediaType: string;
    width: number;
  }): PageDocument {
    const text = Buffer.from(props.content).toString('utf8');
    this.asked.push({
      text,
      mediaType: props.mediaType,
      width: props.width,
    });
    return { html: `<main>${text}</main>`, drawsDiagrams: true };
  }
}

class ScriptedRenderer implements PageRenderer {
  readonly drawn: {
    html: string;
    width: string;
    drawsDiagrams?: boolean;
  }[] = [];
  private readonly outcome: PageRender | Error;

  constructor(outcome: PageRender | Error) {
    this.outcome = outcome;
  }

  async render(props: {
    html: string;
    width: 'compact' | 'wide';
    drawsDiagrams?: boolean;
  }) {
    this.drawn.push(props);
    if (this.outcome instanceof Error) {
      throw this.outcome;
    }
    return this.outcome;
  }

  async close(): Promise<void> {}
}

class LoopFixtures {
  static async over(props: {
    queue: (RenderJob | Error | null)[];
    outcome: PageRender | Error;
  }) {
    const jobs = new ScriptedJobs(props.queue);
    const renderer = new ScriptedRenderer(props.outcome);
    const documents = new ScriptedDocuments();
    const logged: string[] = [];
    await new PollingRenderLoop({
      jobs,
      documents,
      renderer,
      pollIntervalMilliseconds: 1,
      log: (message) => logged.push(message),
    }).run(jobs.abort.signal);
    return { jobs, renderer, documents, logged };
  }
}

describe('PollingRenderLoop drawing', () => {
  it('draws the document made from the claimed variant at its width and reports the overflow and PNG', async () => {
    const { jobs, renderer, documents } = await LoopFixtures.over({
      queue: [job],
      outcome: {
        overflowPx: 7,
        png: Buffer.from('png bytes'),
        consoleErrors: [],
      },
    });

    expect(documents.asked).toEqual([
      { text: '<p>hello</p>', mediaType: 'text/html', width: 1280 },
    ]);
    expect(renderer.drawn).toEqual([
      {
        html: '<main><p>hello</p></main>',
        width: 'wide',
        drawsDiagrams: true,
      },
    ]);
    expect(jobs.reported).toEqual([
      {
        id: job.id,
        result: {
          outcome: 'rendered',
          overflowPx: 7,
          png: Buffer.from('png bytes').toString('base64'),
        },
      },
    ]);
  });

  it('reports a page that could not be drawn as failed, with why', async () => {
    const { jobs } = await LoopFixtures.over({
      queue: [job],
      outcome: new PageRenderFailedError({ message: 'The page threw: boom' }),
    });

    expect(jobs.reported).toEqual([
      {
        id: job.id,
        result: { outcome: 'failed', message: 'The page threw: boom' },
      },
    ]);
  });
});

describe('PollingRenderLoop problems that are not the page’s', () => {
  it('leaves a job unreported when the browser is unavailable, and carries on', async () => {
    const { jobs, logged } = await LoopFixtures.over({
      queue: [job, null],
      outcome: new BrowserUnavailableError(),
    });

    expect(jobs.reported).toEqual([]);
    expect(logged).toEqual([
      expect.stringContaining(`Render ${job.id} was left unreported`),
    ]);
  });

  it('logs and carries on when Mission Control cannot be asked', async () => {
    const { jobs, logged } = await LoopFixtures.over({
      queue: [
        new MissionControlUnavailableError({
          operation: 'claim a render',
          status: 502,
        }),
        job,
      ],
      outcome: { overflowPx: 0, png: Buffer.from('p'), consoleErrors: [] },
    });

    expect(logged).toEqual([
      expect.stringContaining('Could not claim a render'),
    ]);
    expect(jobs.reported).toHaveLength(1);
  });
});
