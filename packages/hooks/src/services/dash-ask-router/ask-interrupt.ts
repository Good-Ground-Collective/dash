/**
 * Turns the signals that end a routed hook, such as Claude Code stopping it or the terminal
 * closing, into an `AbortSignal` the router can act on, so the hook withdraws its question
 * instead of dying with it open in Dash.
 */
export class AskInterrupt {
  private readonly controller = new AbortController();
  private readonly listener: () => void;

  constructor() {
    this.listener = () => {
      this.controller.abort();
    };
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Starts listening, which stops the signals' default of ending the process. Call `stop` once the ask settles. */
  start(): this {
    for (const name of AskInterrupt.SIGNALS) {
      process.on(name, this.listener);
    }
    return this;
  }

  stop(): void {
    for (const name of AskInterrupt.SIGNALS) {
      process.off(name, this.listener);
    }
  }

  static readonly SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const;
}
