/**
 * One request to `ObjectivesStub`: the method and body it was sent with, the address, and whether a
 * person is signed in.
 */
export interface StubRouteRequest {
  method: string;
  body: string;
  url: URL;
  signedIn: boolean;
}
