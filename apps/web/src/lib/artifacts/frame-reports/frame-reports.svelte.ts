/** What a frame says of the pins it was asked to draw. */
export interface PinReport {
  attached: readonly number[];
  detached: readonly number[];
}

/** What each frame reported about the pins or passages it was asked to draw, by the variant key of the frame. A report replaces that frame's earlier one, and is forgotten when the frame loads another document or leaves the screen. Read the properties inside a reactive scope. */
export class FrameReportsSvelte {
  private reports = $state.raw<ReadonlyMap<string, PinReport>>(new Map());

  /** The numbers of the comments any frame says it could not find a place for. */
  get detached(): ReadonlySet<number> {
    return new Set(
      [...this.reports.values()].flatMap((report) => report.detached),
    );
  }

  /** Records what the frame of `variantKey` reported after it was sent its pins, replacing its earlier report. */
  report(props: { variantKey: string; report: PinReport }): void {
    this.reports = new Map(this.reports).set(props.variantKey, props.report);
  }

  /** Forgets what the frame of `variantKey` reported, because it loaded another document or left the screen, and has not reported on what it shows now. */
  forget(variantKey: string): void {
    if (!this.reports.has(variantKey)) return;
    const next = new Map(this.reports);
    next.delete(variantKey);
    this.reports = next;
  }
}
