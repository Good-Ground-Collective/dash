import type {
  MajorBreakNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type {
  MajorBreakRead,
  MajorBreakReplacement,
} from '#src/agents/repositories/needs-you-items/needs-you-item-major-breaks.ts';
import type { BrokenWorkflow } from '#src/github-feed/contracts/major-break.ts';

/** The `major_break` items of `InMemoryNeedsYouItems`, held open once per connection, repository and workflow as the Drizzle repository holds them. */
export class InMemoryMajorBreaks {
  /** `sources` says whom and which connection each item was raised for. */
  static replace(
    props: MajorBreakRead & {
      items: NeedsYouItem[];
      sources: Map<string, { userId: string; connectionId: string }>;
    },
  ): MajorBreakReplacement {
    const { items } = props;
    const open = items.flatMap((item, index) =>
      item.kind === 'major_break' &&
      item.resolvedAt === null &&
      props.sources.get(item.id)?.connectionId === props.connectionId
        ? [{ item, index }]
        : [],
    );
    const result: MajorBreakReplacement = { opened: [], resolved: [] };

    const recentlyBroken = props.broken.filter(
      ({ ranAt }) => ranAt >= props.idleBefore,
    );
    for (const broken of recentlyBroken) {
      const alreadyOpen = open.some(
        ({ item }) =>
          item.workflow.repository === broken.repository &&
          item.workflow.name === broken.workflow,
      );
      if (alreadyOpen) continue;

      const item = InMemoryMajorBreaks.itemOf(broken);
      items.push(item);
      props.sources.set(item.id, {
        userId: props.userId,
        connectionId: props.connectionId,
      });
      result.opened.push(item);
    }

    for (const { item, index } of open) {
      const workflow = {
        repository: item.workflow.repository,
        workflow: item.workflow.name,
      };
      const matches = (broken: BrokenWorkflow) =>
        broken.repository === workflow.repository &&
        broken.workflow === workflow.workflow;
      const stillBroken = recentlyBroken.some(matches);
      const lastRun = Math.max(
        Date.parse(item.openedAt),
        props.broken.find(matches)?.ranAt.getTime() ?? 0,
      );
      const idle = lastRun < props.idleBefore.getTime();
      if (idle || (!stillBroken && props.isOver(workflow))) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        items[index] = closed;
        result.resolved.push(closed);
      }
    }
    return result;
  }

  private static itemOf(broken: BrokenWorkflow): MajorBreakNeedsYouItem {
    return {
      id: crypto.randomUUID(),
      kind: 'major_break',
      workflow: {
        repository: broken.repository,
        name: broken.workflow,
        branch: broken.branch,
        runNumber: broken.runNumber,
        runUrl: broken.runUrl,
      },
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
  }
}
