/** Who filed a report and where their session runs, beside what the call itself carries. A value that is not known is `undefined`. */
export interface ReportFiling {
  sessionId: string;
  repository: string | undefined;
  taskId: string | undefined;
  sandbox: string | undefined;
  dashHooksVersion: string | undefined;
}
