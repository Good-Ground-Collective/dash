/** How one route is called about the target workspace by someone whose own workspace is another. */
export interface RouteCall {
  url: string;
  payload?: object;
  headers?: Record<string, string>;
}
