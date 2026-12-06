import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServiceAccountKind } from '#src/auth/contracts/service-account.ts';

/** What a stored account is. It follows from which identity the account holds: an agent name, a bench id, or neither. */
export class ServiceAccountKinds {
  static of(principal: ServicePrincipal): ServiceAccountKind {
    if (principal.agentName !== null) {
      return 'agent';
    }
    return principal.benchId === null ? 'service' : 'bench';
  }
}
