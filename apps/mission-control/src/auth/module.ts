import type { BetterAuthPlugin } from 'better-auth';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  type AgentAuthentication,
  ApiKeyAuthentication,
} from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  type DeviceAuthentication,
  RegistryDeviceAuthentication,
} from '#src/auth/exposures/device-authentication/device-authentication.ts';
import { AppearanceEndpoints } from '#src/auth/exposures/appearance-endpoints/appearance-endpoints.ts';
import {
  DeviceSignInEndpoints,
  type DeviceSignInRegistry,
} from '#src/auth/exposures/device-sign-in-endpoints/device-sign-in-endpoints.ts';
import { BenchPairingEndpoints } from '#src/auth/exposures/bench-pairing-endpoints/bench-pairing-endpoints.ts';
import { AuthHandlerRoutes } from '#src/auth/exposures/auth-handler/auth-handler-routes.ts';
import { ServiceAccountEndpoints } from '#src/auth/exposures/service-account-endpoints/service-account-endpoints.ts';
import { TimeZoneRoutes } from '#src/auth/exposures/time-zone-routes/time-zone-routes.ts';
import { BetterAuthBenchPairingRepository } from '#src/auth/repositories/bench-pairings/bench-pairing-repository.ts';
import type { AuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import {
  type ApiKeyPrefix,
  type ApiKeys,
  PluginApiKeys,
} from '#src/auth/services/api-keys/api-keys.ts';
import { OwnedBenchPairing } from '#src/auth/services/bench-pairing/bench-pairing.ts';
import {
  deviceTokenMintSeconds,
  freshSessionSeconds,
  MaxAgeFreshSession,
} from '#src/auth/services/fresh-session/fresh-session.ts';
import {
  BetterAuthIdentity,
  type Identity,
  type IdentitySettings,
} from '#src/auth/services/identity/identity.ts';
import { BetterAuthPersonTimeZones } from '#src/auth/services/person-time-zones/person-time-zones.ts';
import { ServiceAccountPairedBenches } from '#src/auth/services/paired-benches/paired-benches.ts';
import { FreshSessionOwner } from '#src/auth/services/session-owner/session-owner.ts';
import {
  OwnedServiceAccounts,
  type ServiceAccounts,
} from '#src/auth/services/service-accounts/service-accounts.ts';
import {
  type ServicePrincipals,
  StoredServicePrincipals,
} from '#src/auth/services/service-principals/service-principals.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';

/** Who is calling: Better Auth under `/api/auth`, with people and service principals in one `user` table. People sign in with passkeys and save their appearance and time zone; service accounts send API keys, which other modules check through `agentAuthentication`. Phones sign in with a device token minted from a fresh passkey sign-in, which other modules check through `deviceAuthentication`. Benches pair with a device code a person approves with a fresh passkey sign-in. The auth handler replaces every body parser, so it and the time zone routes each register in their own scope. */
export class AuthModule implements HttpModule {
  readonly identity: Identity;
  readonly plugin: FastifyPluginAsyncZod;
  readonly servicePrincipals: ServicePrincipals;
  readonly serviceAccounts: ServiceAccounts;
  readonly agentAuthentication: AgentAuthentication;
  readonly deviceAuthentication: DeviceAuthentication;

  constructor(
    props: {
      store: AuthStore;
      servicePrincipalRepository: ServicePrincipalRepository;
      apiKeyPrefix: ApiKeyPrefix;
      /** Where phones' device tokens are kept. Without one, no device token signs anyone in and the device sign-in endpoints are not mounted. */
      deviceRegistry?: DeviceSignInRegistry | undefined;
      /** How often a bench may ask whether its pairing code was approved. Defaults to 5 seconds. */
      benchPairingPollSeconds?: number;
    } & IdentitySettings,
  ) {
    this.servicePrincipals = new StoredServicePrincipals({
      repository: props.servicePrincipalRepository,
    });
    const apiKeys = new PluginApiKeys({ prefix: props.apiKeyPrefix });
    this.serviceAccounts = new OwnedServiceAccounts({
      servicePrincipals: this.servicePrincipals,
      apiKeys,
    });
    const sessionOwner = new FreshSessionOwner({
      freshSession: new MaxAgeFreshSession({
        maxAgeSeconds: freshSessionSeconds,
      }),
    });
    const endpoints = new ServiceAccountEndpoints({
      serviceAccounts: this.serviceAccounts,
      sessionOwner,
    });
    const benchPairing = this.benchPairing({
      apiKeys,
      sessionOwner,
      webOrigin: props.webOrigin,
      pollIntervalSeconds: props.benchPairingPollSeconds,
    });

    const deviceSignIn = this.deviceSignIn({
      deviceRegistry: props.deviceRegistry,
      sessionOwner,
    });

    this.identity = new BetterAuthIdentity({
      ...props,
      storage: props.store.storage,
      plugins: [
        ...apiKeys.plugins,
        endpoints.plugin,
        ...benchPairing.plugins,
        ...deviceSignIn,
        new AppearanceEndpoints().plugin,
        BetterAuthPersonTimeZones.PLUGIN,
      ],
    });
    this.agentAuthentication = new ApiKeyAuthentication({
      identity: this.identity,
      serviceAccounts: this.serviceAccounts,
    });
    this.deviceAuthentication = new RegistryDeviceAuthentication({
      registry: props.deviceRegistry ?? { verify: async () => null },
    });

    this.plugin = this.scoped();
  }

  private benchPairing(props: {
    apiKeys: ApiKeys;
    sessionOwner: FreshSessionOwner;
    webOrigin: string;
    pollIntervalSeconds: number | undefined;
  }): BenchPairingEndpoints {
    return new BenchPairingEndpoints({
      pairing: new OwnedBenchPairing({
        repository: new BetterAuthBenchPairingRepository(),
        pairedBenches: new ServiceAccountPairedBenches({
          servicePrincipals: this.servicePrincipals,
          apiKeys: props.apiKeys,
        }),
      }),
      sessionOwner: props.sessionOwner,
      webOrigin: props.webOrigin,
      pollIntervalSeconds: props.pollIntervalSeconds,
    });
  }

  private deviceSignIn(props: {
    deviceRegistry: DeviceSignInRegistry | undefined;
    sessionOwner: FreshSessionOwner;
  }): readonly BetterAuthPlugin[] {
    if (props.deviceRegistry === undefined) {
      return [];
    }

    return new DeviceSignInEndpoints({
      deviceRegistry: props.deviceRegistry,
      sessionOwner: props.sessionOwner,
      mintOwner: new FreshSessionOwner({
        freshSession: new MaxAgeFreshSession({
          maxAgeSeconds: deviceTokenMintSeconds,
        }),
      }),
    }).plugins;
  }

  private scoped(): FastifyPluginAsyncZod {
    const routes = new AuthHandlerRoutes({ identity: this.identity });
    const timeZoneRoutes = new TimeZoneRoutes({
      timeZones: new BetterAuthPersonTimeZones({ identity: this.identity }),
      identity: this.identity,
    });
    return async (app) => {
      await app.register(async (scope) => {
        routes.register(scope);
      });
      await app.register(async (scope) => {
        timeZoneRoutes.register(scope);
      });
      app.addHook('onReady', async () => {
        const token = await this.identity.issueSetupToken();
        if (token !== null) {
          app.log.warn(
            { setupToken: token },
            'Nobody has signed up yet. Open /setup in Dash and enter this one-time setup token. It is replaced at every boot until someone signs up.',
          );
        }
      });
    };
  }
}
