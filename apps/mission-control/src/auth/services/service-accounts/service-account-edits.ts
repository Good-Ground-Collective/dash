import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServiceAccountChanges } from '#src/auth/contracts/service-account.ts';
import {
  type ApiKeyScope,
  pairingOnlyScopeSchema,
} from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import {
  ServiceAccountKindChangeError,
  ServiceAccountScopesRequiredError,
} from '#src/auth/errors.ts';
import type { ServicePrincipalChange } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { ServiceAccountKinds } from '#src/auth/services/service-accounts/service-account-kinds.ts';

const benchOnlyScopes: ReadonlySet<ApiKeyScope> = new Set([
  'heartbeat:write',
  'telemetry:write',
]);

/** What an owner's edit does to a stored account. */
export class ServiceAccountEdits {
  /** The stored account after the edit. Throws `ServiceAccountKindChangeError` for any kind change other than a bench becoming a service, and `ServiceAccountScopesRequiredError` when a bench becoming a service would keep no scopes. */
  static apply(props: {
    principal: ServicePrincipal;
    input: ServiceAccountChanges;
  }): ServicePrincipalChange {
    const { principal, input } = props;
    const becomesService = ServiceAccountEdits.becomesService({
      principal,
      to: input.kind,
    });
    return {
      name: input.name,
      description: input.description,
      hue: input.hue ?? principal.hue,
      scopes: ServiceAccountEdits.scopes({ principal, input, becomesService }),
      benchId: becomesService ? null : principal.benchId,
    };
  }

  private static becomesService(props: {
    principal: ServicePrincipal;
    to: ServiceAccountChanges['kind'];
  }): boolean {
    const from = ServiceAccountKinds.of(props.principal);
    if (props.to === undefined || props.to === from) {
      return false;
    }
    if (from === 'bench' && props.to === 'service') {
      return true;
    }
    throw new ServiceAccountKindChangeError({ from, to: props.to });
  }

  /** The chosen scopes plus the ones only a bench pairing can grant, which the form can't offer and so mustn't drop. A service has no bench to pair, so it keeps none, and it can't report heartbeats or telemetry, so it drops those too. */
  private static scopes(props: {
    principal: ServicePrincipal;
    input: { scopes: ApiKeyScope[] };
    becomesService: boolean;
  }): ApiKeyScope[] {
    const pairingOnly = props.becomesService
      ? []
      : props.principal.scopes.filter(
          (scope) => pairingOnlyScopeSchema.safeParse(scope).success,
        );

    const chosen = props.becomesService
      ? props.input.scopes.filter((scope) => !benchOnlyScopes.has(scope))
      : props.input.scopes;

    if (props.becomesService && chosen.length === 0) {
      throw new ServiceAccountScopesRequiredError();
    }

    return [...new Set([...chosen, ...pairingOnly])];
  }
}
