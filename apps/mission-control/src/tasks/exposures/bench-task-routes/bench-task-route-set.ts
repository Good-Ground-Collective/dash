import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { BenchTaskChatRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-chat-routes.ts';
import { BenchTaskCredentialRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-credential-routes.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import type { BenchTaskChat } from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import { BenchTaskImageRoutes } from '#src/tasks/images/exposures/bench-task-image-routes/bench-task-image-routes.ts';
import type { BenchTaskImages } from '#src/tasks/images/services/bench-task-images/bench-task-images.ts';
import type { BenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import type { RunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';

const benchTaskRouteSetPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  benchQueue: z.custom<BenchTaskQueue>(),
  benchChat: z.custom<BenchTaskChat>(),
  benchImages: z.custom<BenchTaskImages>(),
  runCredentialRelease: z.custom<RunCredentialRelease>(),
});

/** Every route a bench calls about its tasks, each for that bench's own key. */
export class BenchTaskRouteSet {
  private readonly routes: readonly {
    register(app: ZodFastifyInstance): void;
  }[];

  constructor(props: z.input<typeof benchTaskRouteSetPropsSchema>) {
    const parsed = benchTaskRouteSetPropsSchema.parse(props);
    const { authentication } = parsed;
    this.routes = [
      new BenchTaskRoutes({ authentication, queue: parsed.benchQueue }),
      new BenchTaskChatRoutes({ authentication, chat: parsed.benchChat }),
      new BenchTaskImageRoutes({ authentication, images: parsed.benchImages }),
      new BenchTaskCredentialRoutes({
        authentication,
        release: parsed.runCredentialRelease,
      }),
    ];
  }

  register(app: ZodFastifyInstance): void {
    for (const route of this.routes) {
      route.register(app);
    }
  }
}
