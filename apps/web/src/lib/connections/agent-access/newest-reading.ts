/** Keeps a slow older answer from replacing a newer one. */
export class NewestReading {
  private asked = 0;
  private taken = 0;

  /** Marks a question asked now. Call the result when its answer arrives: false means a later question's answer is already in. */
  ask(): () => boolean {
    this.asked += 1;
    const ticket = this.asked;
    return () => {
      if (ticket < this.taken) return false;
      this.taken = ticket;
      return true;
    };
  }
}
