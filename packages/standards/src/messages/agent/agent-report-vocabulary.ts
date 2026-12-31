/** What a report is. Closed: a new one is a major version of `agent.report`. */
export const agentReportKinds = ['problem', 'improvement'] as const;

/** Where a report is aimed. The wire accepts any other area. */
export const knownAgentReportAreas = [
  'sandbox',
  'harness',
  'dash',
  'plugin',
  'repo',
  'unsure',
] as const;

/** The longest area, in characters. */
export const agentReportAreaMax = 64;

/** The longest component name, in characters. */
export const agentReportComponentMax = 200;

/** The longest summary, in characters. */
export const agentReportSummaryMax = 200;

/** The longest details, in characters. */
export const agentReportDetailsMax = 4000;

/** The longest workaround, in characters. */
export const agentReportWorkaroundMax = 1000;

/** The longest suggestion, in characters. */
export const agentReportSuggestionMax = 1000;

/** The most reports one session files, its sub-agents' included. The schemas can't count them, so whoever takes reports enforces it. */
export const agentReportsPerSessionMax = 20;
