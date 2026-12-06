import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { OriginSettings } from '#src/serving/definitions/config/origin-config.ts';
import { ResponseHeaders } from '#src/serving/definitions/response-headers/response-headers.ts';
import { FrameRoutes } from '#src/serving/exposures/frame-routes/frame-routes.ts';
import { HealthRoutes } from '#src/serving/exposures/health-routes/health-routes.ts';
import { ResponseHeaderHook } from '#src/serving/exposures/response-header-hook/response-header-hook.ts';
import { ThumbnailRoutes } from '#src/serving/exposures/thumbnail-routes/thumbnail-routes.ts';
import type { ArtifactBytes } from '#src/serving/services/artifact-bytes/artifact-bytes.ts';
import { S3ArtifactBytes } from '#src/serving/services/artifact-bytes/s3-artifact-bytes.ts';
import type { ArtifactVersions } from '#src/serving/services/artifact-versions/artifact-versions.ts';
import { MissionControlArtifactVersions } from '#src/serving/services/artifact-versions/mission-control-artifact-versions.ts';
import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import { FileFramePicker } from '#src/serving/services/frame-picker/file-frame-picker.ts';
import type { FrameWrapper } from '#src/serving/services/frame-wrapping/frame-wrapper.ts';
import { KitFrameWrapper } from '#src/serving/services/frame-wrapping/kit-frame-wrapper.ts';

const servingModulePropsSchema = z.object({
  versions: z.custom<ArtifactVersions>(),
  bytes: z.custom<ArtifactBytes>(),
  wrapper: z.custom<FrameWrapper>(),
  webOrigin: z.url(),
  logLevel: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  build: z.object({
    version: z.string().nullable(),
    commit: z.string().nullable(),
  }),
});

/**
 * Serves artifact versions to the browser: the frame wrapper at `/v/:versionId/:variantKey`, thumbnails at `/t/:sha256.png`, and `/healthz`. Which versions exist comes from Mission Control and the bytes from the bucket under a read-only key. Every response carries the CSP that sandboxes it, and no response sets or reads a cookie.
 */
export class ServingModule {
  private readonly props: z.output<typeof servingModulePropsSchema>;

  constructor(input: z.input<typeof servingModulePropsSchema>) {
    this.props = servingModulePropsSchema.parse(input);
  }

  /** A Fastify app serving the module's routes. */
  async build(): Promise<FastifyInstance> {
    const app = Fastify({ logger: { level: this.props.logLevel } });
    this.register(app);
    return app;
  }

  /** Adds the security headers and every route to `app`. The headers hook belongs to the root instance, so it covers errors and unknown paths too. */
  register(app: FastifyInstance): void {
    new ResponseHeaderHook({
      headers: new ResponseHeaders({ webOrigin: this.props.webOrigin }),
    }).register(app);
    new HealthRoutes({ build: this.props.build }).register(app);
    new FrameRoutes({
      versions: this.props.versions,
      bytes: this.props.bytes,
      wrapper: this.props.wrapper,
    }).register(app);
    new ThumbnailRoutes({ bytes: this.props.bytes }).register(app);
  }

  /** Wires the module from the environment's settings and the built kit stylesheet. */
  static on(props: {
    settings: OriginSettings;
    kitCss: string;
  }): ServingModule {
    const { settings } = props;
    return new ServingModule({
      versions: new MissionControlArtifactVersions(settings.missionControl),
      bytes: new S3ArtifactBytes(settings.storage),
      wrapper: new KitFrameWrapper({
        kitCss: props.kitCss,
        bridge: new FileFrameBridge(),
        picker: new FileFramePicker(),
      }),
      webOrigin: settings.webOrigin,
      logLevel: settings.logLevel,
      build: settings.build,
    });
  }
}
