import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  benchHarnessesMessageSchema,
  benchInfoMessageSchema,
  benchMetricsMessageSchema,
  benchMetricsReceiptSchema,
  benchProcessesMessageSchema,
  benchReportParamsSchema,
} from '#src/benches/contracts/bench-report.ts';
import { benchStateSchema } from '#src/benches/contracts/bench-state.ts';
import type { BenchReports } from '#src/benches/services/bench-reports/bench-reports.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const benchReportsRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  reports: z.custom<BenchReports>(),
});

/**
 * `POST /api/benches/:benchId/info`, `/metrics`, `/processes` and `/harnesses`, for the key of
 * bench `:benchId` with `telemetry:write`. Another bench's key, and any agent key, answers 403.
 * Info, processes and harnesses answer the bench's state. A metrics sample answers 201 when it is
 * new and 200 when the bench already stored that sample time, or when it is too old to keep.
 */
export class BenchReportsRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly reports: BenchReports;

  constructor(props: z.input<typeof benchReportsRoutesPropsSchema>) {
    const parsed = benchReportsRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.reports = parsed.reports;
  }

  register(app: ZodFastifyInstance): void {
    this.registerInfo(app);
    this.registerMetrics(app);
    this.registerProcesses(app);
    this.registerHarnesses(app);
  }

  private registerInfo(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/info',
      {
        config: RouteWrites.machine(
          'A bench daemon reports with a telemetry:write API key.',
        ),
        onRequest: this.authentication.require('telemetry:write'),
        schema: {
          params: benchReportParamsSchema,
          body: benchInfoMessageSchema,
          response: { 200: benchStateSchema },
        },
      },
      async (request) =>
        this.reports.reportInfo({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          message: request.body,
        }),
    );
  }

  private registerMetrics(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/metrics',
      {
        config: RouteWrites.machine(
          'A bench daemon reports with a telemetry:write API key.',
        ),
        onRequest: this.authentication.require('telemetry:write'),
        schema: {
          params: benchReportParamsSchema,
          body: benchMetricsMessageSchema,
          response: {
            200: benchMetricsReceiptSchema,
            201: benchMetricsReceiptSchema,
          },
        },
      },
      async (request, reply) => {
        const receipt = await this.reports.reportMetrics({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          message: request.body,
        });
        return reply
          .code(receipt.outcome === 'created' ? 201 : 200)
          .send(receipt);
      },
    );
  }

  private registerProcesses(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/processes',
      {
        config: RouteWrites.machine(
          'A bench daemon reports with a telemetry:write API key.',
        ),
        onRequest: this.authentication.require('telemetry:write'),
        schema: {
          params: benchReportParamsSchema,
          body: benchProcessesMessageSchema,
          response: { 200: benchStateSchema },
        },
      },
      async (request) =>
        this.reports.reportProcesses({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          message: request.body,
        }),
    );
  }

  private registerHarnesses(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/harnesses',
      {
        config: RouteWrites.machine(
          'A bench daemon reports with a telemetry:write API key.',
        ),
        onRequest: this.authentication.require('telemetry:write'),
        schema: {
          params: benchReportParamsSchema,
          body: benchHarnessesMessageSchema,
          response: { 200: benchStateSchema },
        },
      },
      async (request) =>
        this.reports.reportHarnesses({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          message: request.body,
        }),
    );
  }
}
