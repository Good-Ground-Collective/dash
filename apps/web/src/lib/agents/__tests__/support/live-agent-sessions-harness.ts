import { vi } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { LiveAgentSessions } from '#lib/agents/live-agent-sessions.ts';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';

const { wire } = SampleAgentSessions;

/** Drives a LiveAgentSessions against a fake event stream and a scripted read. */
export class Reads {
  calls = 0;
  answers: (AgentSession[] | Error | Promise<AgentSession[]>)[] = [];
  during: () => void = () => undefined;

  list = async (): Promise<AgentSession[]> => {
    this.calls += 1;
    this.during();
    const answer = this.answers.shift() ?? [];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

export class Following {
  static async flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  static of(props: { initial: AgentSession[]; loaded?: boolean }) {
    const reads = new Reads();
    const feed = new LiveAgentSessions({
      initial: props.initial,
      loaded: props.loaded ?? true,
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
      reads,
    });
    return { feed, reads };
  }
}

export class Frames {
  static send(state: Parameters<typeof wire>[0]): void {
    FakeEventSource.latest().send({
      type: 'agent.session.updated',
      data: wire(state),
    });
  }
}
