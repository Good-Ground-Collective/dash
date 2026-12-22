import { describe, expect, it } from 'vitest';

import { ChatTurnState } from '#src/run/services/chat-session/chat-turn-state.ts';

describe('ChatTurnState', () => {
  it('starts with no turn running', () => {
    const state = new ChatTurnState();

    expect(state.running).toBe(false);
    expect(state.turnMayBeRunning).toBe(false);
    expect(state.interruptRequested).toBe(false);
    expect(state.lastTurnInterrupted).toBe(false);
  });

  it('runs a turn from a prompt read until its result', () => {
    const state = new ChatTurnState();

    state.promptRead();
    expect(state.running).toBe(true);
    state.turnEnded({ interrupted: false });

    expect(state.running).toBe(false);
    expect(state.turnMayBeRunning).toBe(false);
  });

  it('keeps a turn possibly running when a follow-up was read ahead of the result', () => {
    const state = new ChatTurnState();

    state.promptRead();
    state.promptRead();
    state.turnEnded({ interrupted: false });

    expect(state.running).toBe(false);
    expect(state.turnMayBeRunning).toBe(true);
    state.activity();
    expect(state.running).toBe(true);
    expect(state.turnMayBeRunning).toBe(true);
  });

  it('clears a pending interrupt when the turn ends and records it was interrupted', () => {
    const state = new ChatTurnState();
    state.promptRead();

    state.interruptRequestedNow();
    expect(state.interruptRequested).toBe(true);
    state.turnEnded({ interrupted: true });

    expect(state.interruptRequested).toBe(false);
    expect(state.lastTurnInterrupted).toBe(true);
  });

  it('clears a pending interrupt the SDK refused', () => {
    const state = new ChatTurnState();
    state.promptRead();
    state.interruptRequestedNow();

    state.interruptFailed();

    expect(state.interruptRequested).toBe(false);
  });

  it('drops a stale interrupt when a prompt is read between turns', () => {
    const state = new ChatTurnState();
    state.promptRead();
    state.interruptRequestedNow();
    state.turnEnded({ interrupted: false });
    state.interruptRequestedNow();

    state.promptRead();

    expect(state.interruptRequested).toBe(false);
  });
});
