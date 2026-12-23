/** How many agents a token is lent to, for a row that can't name them. */
export class LentAgentCount {
  static phrase(agents: number): string {
    return agents === 1 ? '1 agent' : `${agents} agents`;
  }
}
