import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { ClaudeTokenWaits } from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ChatSessionOptions } from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import type { OwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import { ObjectiveTaskRoutes } from '#src/tasks/exposures/objective-task-routes/objective-task-routes.ts';
import { TaskChatRoutes } from '#src/tasks/exposures/task-routes/task-chat-routes.ts';
import { TaskSettingsRoutes } from '#src/tasks/exposures/task-routes/task-settings-routes.ts';
import { TaskThreadRoutes } from '#src/tasks/exposures/task-routes/task-thread-routes.ts';
import { TaskImageRoutes } from '#src/tasks/images/exposures/task-image-routes/task-image-routes.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { OwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import type { OwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { LookedUpTaskAgentNames } from '#src/tasks/services/task-agent-names/task-agent-names.ts';
import type { TaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { CombinedTaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const ownerTaskRoutesPropsSchema = z.object({
  queue: z.custom<TaskQueue>(),
  threads: z.custom<OwnedTaskThreads>(),
  settings: z.custom<OwnedTaskSettings>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  chats: z.custom<OwnedTaskChats>(),
  chatOptions: z.custom<ChatSessionOptions>(),
  images: z.custom<OwnedTaskImages>(),
  agents: z.custom<AgentProfileLookup>(),
  capabilities: z.custom<BenchCapabilities>(),
  tokenWaits: z.custom<ClaudeTokenWaits>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Every task route a signed-in person calls. */
export class OwnerTaskRoutes {
  private readonly routes: readonly {
    register(app: ZodFastifyInstance): void;
  }[];

  constructor(props: z.input<typeof ownerTaskRoutesPropsSchema>) {
    const parsed = ownerTaskRoutesPropsSchema.parse(props);
    const { identity, workspaces, threads, images } = parsed;
    const factsLookup = new CombinedTaskViewFactsLookup({
      agentNames: new LookedUpTaskAgentNames({ agents: parsed.agents }),
      capabilities: parsed.capabilities,
      tokenWaits: parsed.tokenWaits,
    });
    this.routes = [
      new TaskThreadRoutes({
        queue: parsed.queue,
        threads,
        identity,
        workspaces,
        factsLookup,
      }),
      new TaskChatRoutes({
        chats: parsed.chats,
        chatOptions: parsed.chatOptions,
        images,
        identity,
        workspaces,
        factsLookup,
      }),
      new TaskImageRoutes({ images, identity, workspaces }),
      new TaskSettingsRoutes({
        settings: parsed.settings,
        benchPicker: parsed.benchPicker,
        identity,
        workspaces,
      }),
      new ObjectiveTaskRoutes({
        threads,
        identity,
        workspaces,
        factsLookup,
      }),
    ];
  }

  register(app: ZodFastifyInstance): void {
    for (const route of this.routes) {
      route.register(app);
    }
  }
}
