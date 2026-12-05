/** How long `dash-hooks await` is asked to wait for an answer before the agent gives up on it. */
export const awaitTimeoutMs = 3_600_000;

/** Extra time a question stays open after the await timeout, so an answer that lands as the agent gives up is still brought back. */
export const awaitMarginMs = 300_000;

/** How long a question stays open without an answer: past this no agent can still be waiting for it. */
export const openQuestionLifetimeMs = awaitTimeoutMs + awaitMarginMs;
