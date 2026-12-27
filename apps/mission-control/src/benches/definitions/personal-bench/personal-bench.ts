import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';

/** A bench its pairer marked Personal takes only their work. */
export class PersonalBench {
  /** Whether the bench turns away work owned by `workOwnerId`, the person who started it, whoever is asking. */
  static refuses(props: {
    bench: Pick<ServicePrincipal, 'personal' | 'ownerUserId'>;
    workOwnerId: string;
  }): boolean {
    return (
      props.bench.personal && props.bench.ownerUserId !== props.workOwnerId
    );
  }
}
