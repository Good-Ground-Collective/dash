export interface RenderLoop {
  /** Claims and draws jobs one at a time until `signal` aborts, waiting between asks while none is waiting. A job being drawn when it aborts is finished first. */
  run(signal: AbortSignal): Promise<void>;
}
