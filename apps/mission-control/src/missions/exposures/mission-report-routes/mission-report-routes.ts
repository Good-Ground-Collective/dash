import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  missionReportResultSchema,
  missionReportSchema,
} from '#src/missions/contracts/mission-report.ts';
import type { MissionReportIngest } from '#src/missions/services/mission-report-ingest/mission-report-ingest.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';

const missionReportRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  ingest: z.custom<MissionReportIngest>(),
});

/** The largest `mission.status` the standards accept, so a valid report is never refused with Fastify's 1 MiB default. */
export const missionReportBodyLimitBytes = JsonSizeBound.maxBytes(
  missionStatus.schema,
);

/**
 * `POST /api/agents/:reporterName/missions`, for a service account key with `heartbeat:write`: a
 * forwarder delivers one `mission.status` envelope and Mission Control keeps it as the latest
 * snapshot of its repository and scope for the person who owns the key. It answers 200 whether
 * the report is stored or an equal or newer one is already kept, 422 for a snapshot that is not
 * version 1 or was taken over another scope than the report names, and 403 for an agent key
 * reporting as another name. A bench key may report for any name.
 */
export class MissionReportRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly ingest: MissionReportIngest;

  constructor(props: z.input<typeof missionReportRoutesPropsSchema>) {
    const parsed = missionReportRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.ingest = parsed.ingest;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/agents/:reporterName/missions',
      {
        config: RouteWrites.machine(
          'An agent forwarder reports mission status with a heartbeat:write API key.',
        ),
        bodyLimit: missionReportBodyLimitBytes,
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          body: missionReportSchema,
          response: { 200: missionReportResultSchema },
        },
      },
      async (request) =>
        this.ingest.ingest({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          report: request.body,
        }),
    );
  }
}
