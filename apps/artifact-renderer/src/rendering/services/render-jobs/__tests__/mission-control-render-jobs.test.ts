import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MissionControlUnavailableError } from '#src/rendering/errors.ts';
import { FakeHttpServer } from '#src/rendering/services/render-jobs/__tests__/support/fake-http-server.ts';
import { MissionControlRenderJobs } from '#src/rendering/services/render-jobs/mission-control-render-jobs.ts';

const job = {
  id: '10000000-0000-4000-8000-000000000001',
  versionId: '20000000-0000-4000-8000-000000000001',
  variantKey: 'a',
  mediaType: 'text/html',
  width: 'compact',
  content: Buffer.from('<p>hi</p>').toString('base64'),
};

let missionControl: FakeHttpServer;
let jobs: MissionControlRenderJobs;

beforeEach(async () => {
  missionControl = await FakeHttpServer.start();
  jobs = new MissionControlRenderJobs({
    baseUrl: `${missionControl.url}/mc/`,
    apiKey: 'renderer-key',
  });
});

afterEach(async () => {
  await missionControl.stop();
});

describe('MissionControlRenderJobs claim', () => {
  it('posts to the claim route with the renderer’s key and answers the job', async () => {
    missionControl.answerWith(() => ({ status: 200, body: { job } }));

    expect(await jobs.claim()).toEqual(job);
    expect(missionControl.seen).toMatchObject([
      {
        method: 'POST',
        url: '/mc/api/renderer/jobs/claim',
        headers: { authorization: 'Bearer renderer-key' },
      },
    ]);
  });

  it('answers null while no job is waiting', async () => {
    missionControl.answerWith(() => ({ status: 200, body: { job: null } }));

    expect(await jobs.claim()).toBeNull();
  });

  it('throws when Mission Control refuses', async () => {
    missionControl.answerWith(() => ({ status: 403 }));

    await expect(jobs.claim()).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
  });

  it('throws when Mission Control answers something that is no job', async () => {
    missionControl.answerWith(() => ({
      status: 200,
      body: { job: { id: 1 } },
    }));

    await expect(jobs.claim()).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
  });

  it('throws when Mission Control cannot be reached', async () => {
    await missionControl.stop();

    await expect(jobs.claim()).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
    missionControl = await FakeHttpServer.start();
  });
});

describe('MissionControlRenderJobs report', () => {
  it('posts the result under the job’s id', async () => {
    missionControl.answerWith(() => ({ status: 204 }));

    await jobs.report({
      id: job.id,
      result: { outcome: 'failed', message: 'The page threw: boom' },
    });

    expect(missionControl.seen).toMatchObject([
      {
        method: 'POST',
        url: `/mc/api/renderer/jobs/${job.id}/result`,
        headers: { authorization: 'Bearer renderer-key' },
      },
    ]);
    expect(JSON.parse(missionControl.seen[0]?.body ?? '')).toEqual({
      outcome: 'failed',
      message: 'The page threw: boom',
    });
  });

  it('throws when Mission Control does not know the job', async () => {
    missionControl.answerWith(() => ({ status: 404 }));

    await expect(
      jobs.report({
        id: job.id,
        result: { outcome: 'rendered', overflowPx: 0, png: 'AAAA' },
      }),
    ).rejects.toBeInstanceOf(MissionControlUnavailableError);
  });
});
