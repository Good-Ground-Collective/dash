import { taskEarlierMax } from '@good-ground-collective/agentic-communication-standards';

import type { Task } from '#src/tasks/contracts/task.ts';

/** One earlier turn of a thread, as a bench's agent is shown it. */
export interface EarlierTurn {
  taskId: string;
  question: string;
  answer: string;
}

/** The turns of a thread that came before a task: the chain of tasks it follows up or retries. */
export class EarlierTurns {
  /** The parents of `task`, then theirs, and so on, oldest first, at most the nearest ten. A turn that never produced an answer shows an empty one. */
  static before(props: { task: Task; thread: readonly Task[] }): EarlierTurn[] {
    const byId = new Map(props.thread.map((member) => [member.id, member]));
    const chain: Task[] = [];
    const seen = new Set<string>([props.task.id]);

    let parentId = props.task.parentTaskId;
    while (
      parentId !== null &&
      !seen.has(parentId) &&
      chain.length < taskEarlierMax
    ) {
      const parent = byId.get(parentId);
      if (parent === undefined) {
        break;
      }
      seen.add(parent.id);
      chain.push(parent);
      parentId = parent.parentTaskId;
    }

    return chain.reverse().map((turn) => ({
      taskId: turn.id,
      question: turn.question,
      answer: turn.answer ?? '',
    }));
  }
}
