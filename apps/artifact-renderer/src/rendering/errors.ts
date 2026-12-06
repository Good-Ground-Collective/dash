/** The page could not be drawn, for a reason its own content explains, so the agent that made it is told. */
export class PageRenderFailedError extends Error {
  override name = 'PageRenderFailedError';

  constructor(props: { message: string; cause?: unknown }) {
    super(props.message, { cause: props.cause });
  }
}

/** No browser could be started, which says nothing about the page being drawn. */
export class BrowserUnavailableError extends Error {
  override name = 'BrowserUnavailableError';

  constructor(options?: { cause?: unknown }) {
    super('The browser could not be started', options);
  }
}

/** Mission Control could not be reached or refused a request. */
export class MissionControlUnavailableError extends Error {
  override name = 'MissionControlUnavailableError';

  constructor(props: {
    operation: string;
    status: number | null;
    cause?: unknown;
  }) {
    super(
      props.status === null
        ? `Mission Control could not be reached to ${props.operation}`
        : `Mission Control answered ${props.status} to ${props.operation}`,
      { cause: props.cause },
    );
  }
}
