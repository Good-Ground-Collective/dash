import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { BenchConfigRoutes } from '#src/benches/exposures/bench-config/bench-config-routes.ts';
import { BenchSettingsRoutes } from '#src/benches/exposures/bench-settings/bench-settings-routes.ts';
import type { BenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { StoredBenchConfigPulls } from '#src/benches/services/bench-config-pulls/bench-config-pulls.ts';
import { RepositoryOwnedBenchSettings } from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';

const benchesModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  configRepository: z.custom<BenchConfigRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listOwnedBy'>>(),
});

/**
 * What each bench watches. Dash holds a default watch list per operating system and, per bench,
 * only what it changes from them, so a change to the defaults reaches every bench that hasn't
 * overridden them. A bench's daemon pulls its `bench.config` from
 * `GET /api/benches/:benchId/config`, and the people who own a bench read and change its
 * settings at `/api/benches/settings`.
 */
export class BenchesModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof benchesModulePropsSchema>) {
    const props = benchesModulePropsSchema.parse(input);
    const configRoutes = new BenchConfigRoutes({
      authentication: props.authentication,
      pulls: new StoredBenchConfigPulls({ repository: props.configRepository }),
    });
    const settingsRoutes = new BenchSettingsRoutes({
      identity: props.identity,
      settings: new RepositoryOwnedBenchSettings({
        repository: props.configRepository,
        principals: props.principals,
      }),
    });
    this.plugin = async (app) => {
      configRoutes.register(app);
      settingsRoutes.register(app);
    };
  }
}
