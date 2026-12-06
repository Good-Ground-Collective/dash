import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

import { z } from 'zod';

import type { RenderResult } from '#src/rendering/contracts/render-job.ts';
import { FakeHttpServer } from '#src/rendering/services/render-jobs/__tests__/support/fake-http-server.ts';

const run = promisify(execFile);

/** The `docker run` options the Kamal service in deploy/artifact-renderer.yml gets, including its own AppArmor profile. */
const serviceOptions = [
  '--init',
  '--memory',
  '768m',
  '--memory-swap',
  '768m',
  '--shm-size',
  '256m',
  '--cap-drop',
  'ALL',
  '--cap-add',
  'SYS_ADMIN',
  '--security-opt',
  'no-new-privileges:true',
  '--security-opt',
  'apparmor=dash-artifact-renderer',
];

/** Prints the process's AppArmor label, no-new-privileges, seccomp mode and capabilities, whether a plain user namespace can be made, and then launches the image's Chromium once, sandbox on, with its own logging, and prints why it could not start. */
const launchProbe = `
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const read = (file) => { try { return readFileSync(file, 'utf8').trim(); } catch (error) { return String(error); } };
console.log('apparmor label: ' + read('/proc/self/attr/current'));
console.log(read('/proc/self/status').split('\\n').filter((line) => /^(NoNewPrivs|Seccomp|Cap(Inh|Prm|Eff|Bnd|Amb))/.test(line)).join('\\n'));
const unshare = spawnSync('unshare', ['--user', '--map-root-user', 'true'], { encoding: 'utf8' });
console.log('unshare --user: status ' + unshare.status + ' ' + (unshare.error ? String(unshare.error) : unshare.stderr.trim()));
import('playwright-core').then(({ chromium }) =>
  chromium.launch({ chromiumSandbox: true, args: ['--enable-logging=stderr', '--v=1'] }).then(
    (browser) => browser.close().then(() => console.log('Chromium started')),
    (error) => { console.error(String(error)); process.exitCode = 1; },
  ),
);
`;

const failedRunSchema = z.object({ stdout: z.string(), stderr: z.string() });

const reportedResultSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('rendered'),
    overflowPx: z.number(),
    png: z.string(),
  }),
  z.object({ outcome: z.literal('failed'), message: z.string() }),
]);

const capabilityList = z
  .array(z.string())
  .nullable()
  .transform((names) =>
    (names ?? []).map((name) => name.replace(/^CAP_/u, '')),
  );

const hostConfigSchema = z
  .object({
    Memory: z.number(),
    Init: z.boolean().nullable(),
    CapDrop: capabilityList,
    CapAdd: capabilityList,
    SecurityOpt: z.array(z.string()).nullable(),
  })
  .transform((config) => ({
    memoryBytes: config.Memory,
    init: config.Init,
    capDrop: config.CapDrop,
    capAdd: config.CapAdd,
    securityOpt: config.SecurityOpt ?? [],
  }));

const runningRendererImagePropsSchema = z.object({
  image: z.string().min(1),
  missionControl: z.custom<FakeHttpServer>(),
  container: z.string().min(1),
  process: z.custom<ChildProcess>(),
  results: z.custom<Map<string, RenderResult>>(),
});

/** A page the sample pair offers Mission Control to draw. */
export interface SampleJob {
  id: string;
  variantKey: string;
  mediaType: string;
  width: 'compact' | 'wide';
  content: string;
}

/** The real renderer image running against a stand-in for Mission Control, which hands out the jobs given and keeps what is reported for each. */
export class RunningRendererImage {
  private readonly props: z.output<typeof runningRendererImagePropsSchema>;

  private constructor(props: z.input<typeof runningRendererImagePropsSchema>) {
    this.props = runningRendererImagePropsSchema.parse(props);
  }

  /** What was reported for each job id so far. */
  get results(): ReadonlyMap<string, RenderResult> {
    return this.props.results;
  }

  /** What Docker says about the running container's memory cap, `--init`, capabilities and security options. */
  async hostConfig() {
    const { stdout } = await run('docker', [
      'inspect',
      '--format',
      '{{json .HostConfig}}',
      this.props.container,
    ]);
    return hostConfigSchema.parse(JSON.parse(stdout));
  }

  /** Waits until a result has been reported for every job, or `timeoutMilliseconds` passes. */
  async resultsFor(
    jobs: SampleJob[],
    timeoutMilliseconds: number,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMilliseconds;
    while (
      jobs.some(({ id }) => !this.props.results.has(id)) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  async stop(): Promise<void> {
    await run('docker', ['rm', '--force', this.props.container]).catch(
      () => undefined,
    );
    this.props.process.kill();
    await this.props.missionControl.stop();
  }

  /** The user id the image's process runs as. */
  static async userId(image: string): Promise<number> {
    const { stdout } = await run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'node',
      image,
      '-e',
      'console.log(process.getuid())',
    ]);
    return Number(stdout.trim());
  }

  /** Starts the image's Chromium once with the service's options and returns what it printed, so a launch failure can be shown in full. */
  static async launchReport(
    image: string,
    options: string[] = serviceOptions,
  ): Promise<string> {
    try {
      const { stdout, stderr } = await run('docker', [
        'run',
        '--rm',
        ...options,
        '--entrypoint',
        'node',
        image,
        '-e',
        launchProbe,
      ]);
      return `${stdout}${stderr}`.trim();
    } catch (error) {
      const failed = failedRunSchema.safeParse(error);
      return failed.success
        ? `${failed.data.stdout}${failed.data.stderr}`.trim()
        : String(error);
    }
  }

  /** The same launch with capability sets the deploy does not use, so a failed run shows which capability Docker's seccomp profile wanted. Diagnostic only: the service keeps `serviceOptions`. */
  static async capabilityReports(image: string): Promise<string> {
    const variants = {
      'with SYS_CHROOT added': [...serviceOptions, '--cap-add', 'SYS_CHROOT'],
      'with SYS_CHROOT in place of SYS_ADMIN': serviceOptions.map((option) =>
        option === 'SYS_ADMIN' ? 'SYS_CHROOT' : option,
      ),
    };
    const reports = await Promise.all(
      Object.entries(variants).map(async ([name, options]) => {
        const report = await RunningRendererImage.launchReport(image, options);
        const started = report.includes('Chromium started');
        return `${name}: ${started ? 'Chromium started' : 'failed'}`;
      }),
    );
    return reports.join('\n');
  }

  /** Starts the image with the `--init`, memory cap, shared memory, capabilities and security options the Kamal service gets, against a Mission Control that holds `jobs`. */
  static async start(props: {
    image: string;
    jobs: SampleJob[];
  }): Promise<RunningRendererImage> {
    const missionControl = await FakeHttpServer.start();
    const pending = [...props.jobs];
    const results = new Map<string, RenderResult>();
    RunningRendererImage.serve({ missionControl, pending, results });

    const container = `renderer-e2e-${randomUUID().slice(0, 8)}`;
    const child = spawn(
      'docker',
      [
        'run',
        '--rm',
        '--name',
        container,
        '--network',
        'host',
        ...serviceOptions,
        '--env',
        `MISSION_CONTROL_URL=${missionControl.url}`,
        '--env',
        'ARTIFACT_RENDERER_API_KEY=e2e-key',
        '--env',
        'RENDER_POLL_INTERVAL_MS=200',
        props.image,
      ],
      { stdio: 'inherit' },
    );
    return new RunningRendererImage({
      image: props.image,
      missionControl,
      container,
      process: child,
      results,
    });
  }

  private static serve(props: {
    missionControl: FakeHttpServer;
    pending: SampleJob[];
    results: Map<string, RenderResult>;
  }): void {
    props.missionControl.answerWith((request) => {
      if (request.headers.authorization !== 'Bearer e2e-key') {
        return { status: 401 };
      }
      if (request.url.endsWith('/claim')) {
        const next = props.pending.shift();
        return {
          status: 200,
          body: {
            job:
              next === undefined
                ? null
                : {
                    id: next.id,
                    versionId: randomUUID(),
                    variantKey: next.variantKey,
                    mediaType: next.mediaType,
                    width: next.width,
                    content: Buffer.from(next.content).toString('base64'),
                  },
          },
        };
      }
      const id = request.url.split('/').at(-2) ?? '';
      props.results.set(
        id,
        reportedResultSchema.parse(JSON.parse(request.body)),
      );
      return { status: 204 };
    });
  }
}
