/** Someone with no Dash session who tries to approve a code, from a page that names `origin` or names none. */
export class BenchPairingStranger {
  private readonly baseUrl: string;
  private readonly origin: string | undefined;

  constructor(props: { baseUrl: string; origin?: string }) {
    this.baseUrl = props.baseUrl;
    this.origin = props.origin;
  }

  async approve(props: {
    userCode: string;
    benchId: string;
  }): Promise<Response> {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (this.origin !== undefined) {
      headers.set('origin', this.origin);
    }
    return fetch(new URL('/api/auth/bench-pairing/approve', this.baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify(props),
    });
  }
}
