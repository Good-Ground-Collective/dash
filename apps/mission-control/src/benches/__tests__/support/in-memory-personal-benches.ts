import { z } from 'zod';

import type { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import type {
  PersonalBenchChange,
  PersonalBenchRepository,
} from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';

const inMemoryPersonalBenchesPropsSchema = z.object({
  principals: z.custom<InMemoryServicePrincipalRepository>(),
});

/** Marks benches Personal in memory, where no bench has any work. */
export class InMemoryPersonalBenches implements PersonalBenchRepository {
  private readonly principals: InMemoryServicePrincipalRepository;

  constructor(props: z.input<typeof inMemoryPersonalBenchesPropsSchema>) {
    this.principals =
      inMemoryPersonalBenchesPropsSchema.parse(props).principals;
  }

  async change(props: {
    principalId: string;
    personal: boolean;
  }): Promise<PersonalBenchChange> {
    const bench = this.principals.principals.get(props.principalId);
    if (bench !== undefined) {
      this.principals.principals.set(bench.id, {
        ...bench,
        personal: props.personal,
      });
    }
    return 'saved';
  }
}
