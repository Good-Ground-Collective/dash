/** Counts how many pieces of work are inside a lock at once. */
export class ExclusionCounter {
  mostActive = 0;

  private active = 0;

  enter(): void {
    this.active += 1;
    this.mostActive = Math.max(this.mostActive, this.active);
  }

  leave(): void {
    this.active -= 1;
  }
}
