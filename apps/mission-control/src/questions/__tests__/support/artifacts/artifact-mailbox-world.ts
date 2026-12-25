import type { ItemAskLookup } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-asks.ts';
import { InMemoryArtifactOriginVersions } from '#src/artifacts/__tests__/support/in-memory-artifact-origin-versions.ts';
import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { PublishingArtifactCommenting } from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** The artifact records and object store the mailbox tests run over, held in memory. */
export class ArtifactMailboxWorld {
  readonly world = new InMemoryArtifactWorld();
  readonly store = new InMemoryObjectStore();

  /** The artifacts and comments a Needs you item's asks are joined from. */
  get lookup(): Omit<ItemAskLookup, 'questions'> {
    return {
      artifacts: this.world.artifacts,
      comments: this.world.comments,
      thumbnailOrigin: ArtifactMailboxWorld.ORIGIN,
    };
  }

  /** The artifacts module serving upload routes over these records. */
  module(props: {
    auth: Pick<AuthModule, 'agentAuthentication' | 'identity'>;
    liveEvents: LiveEvents;
    workspaces: Pick<WorkspaceRepository, 'membership' | 'memberIds'>;
  }): ArtifactsModule {
    return new ArtifactsModule({
      authentication: props.auth.agentAuthentication,
      objects: this.world.objects,
      artifacts: this.world.artifacts,
      renders: this.world.renders,
      comments: this.world.comments,
      commenting: new PublishingArtifactCommenting({
        comments: this.world.comments,
        liveEvents: props.liveEvents,
        workspaces: props.workspaces,
      }),
      identity: props.auth.identity,
      workspaces: props.workspaces,
      originVersions: new InMemoryArtifactOriginVersions(),
      library: this.world.library,
      store: this.store,
      origin: ArtifactMailboxWorld.ORIGIN,
    });
  }

  static readonly ORIGIN = 'https://artifacts.test';
}
