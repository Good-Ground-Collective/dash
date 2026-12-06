import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';

/** The artifact records and object store the mailbox tests run over, held in memory. */
export class ArtifactMailboxWorld {
  readonly world = new InMemoryArtifactWorld();
  readonly store = new InMemoryObjectStore();

  /** The artifacts module serving upload routes over these records. */
  module(authentication: AgentAuthentication): ArtifactsModule {
    return new ArtifactsModule({
      authentication,
      objects: this.world.objects,
      artifacts: this.world.artifacts,
      renders: this.world.renders,
      store: this.store,
      origin: null,
    });
  }
}
