/** What a faked outside service answers to requests whose URL matches `url`. */
export interface OutsideAnswer {
  url: RegExp;
  body: unknown;
  status?: number;
  headers?: Record<string, string>;
}
