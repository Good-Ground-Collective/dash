import { z } from 'zod';

interface Suite {
  title: string;
  specs: {
    title: string;
    file: string;
    line: number;
    tests: { projectName: string }[];
  }[];
  suites?: Suite[] | undefined;
}

const suiteSchema: z.ZodType<Suite> = z.lazy(() =>
  z.object({
    title: z.string(),
    specs: z.array(
      z.object({
        title: z.string(),
        file: z.string(),
        line: z.number(),
        tests: z.array(z.object({ projectName: z.string() })),
      }),
    ),
    suites: z.array(suiteSchema).optional(),
  }),
);

const reportSchema = z.object({
  config: z.object({ projects: z.array(z.object({ name: z.string() })) }),
  suites: z.array(suiteSchema),
  errors: z.array(z.object({ message: z.string().optional() })),
  stats: z.object({
    expected: z.number(),
    unexpected: z.number(),
    flaky: z.number(),
  }),
});

const propsSchema = z.object({
  json: z
    .string()
    .transform((text) => JSON.parse(text))
    .pipe(reportSchema),
});

/** What Playwright's JSON reporter says about a listing or a run. */
export class E2eReport {
  readonly projects: string[];
  /** Each listed test, named by its project, place and titles. */
  readonly tests: string[];
  readonly errors: string[];
  /** How many tests ran to a result. Skipped tests did not run. */
  readonly ran: number;

  constructor(props: z.input<typeof propsSchema>) {
    const { json: report } = propsSchema.parse(props);

    this.projects = report.config.projects.map(({ name }) => name);
    this.tests = E2eReport.testsOf(report.suites, []);
    this.errors = report.errors.map(({ message }) => message ?? 'unknown');
    this.ran =
      report.stats.expected + report.stats.unexpected + report.stats.flaky;
  }

  private static testsOf(suites: Suite[], titles: string[]): string[] {
    return suites.flatMap((suite) => {
      const path = [...titles, suite.title];

      return [
        ...suite.specs.flatMap((spec) =>
          spec.tests.map(
            ({ projectName }) =>
              `[${projectName}] ${spec.file}:${spec.line} ${[...path.slice(1), spec.title].join(' > ')}`,
          ),
        ),
        ...E2eReport.testsOf(suite.suites ?? [], path),
      ];
    });
  }
}
