/** Lines of the transcript as a bench sends them. */
export class TranscriptLines {
  static agent(seq: number, text = `Line ${seq}`) {
    return { seq, role: 'agent' as const, text };
  }

  static tool(seq: number, text: string, toolName = 'Bash') {
    return { seq, role: 'tool' as const, text, toolName };
  }
}
