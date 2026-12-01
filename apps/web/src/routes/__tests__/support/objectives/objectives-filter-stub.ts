import { z } from 'zod';

const emptyFilter = { show: [], priority: [], due: [], source: [] };

const filterBodySchema = z.strictObject({
  show: z.array(z.enum(['parked', 'done'])),
  priority: z.array(z.enum(['P1', 'P2', 'P3', 'none'])),
  due: z.array(z.enum(['overdue', 'week', 'later', 'none'])),
  source: z.array(z.string()),
});

type StubFilter = z.infer<typeof filterBodySchema>;

/**
 * Mission Control's `GET` and `PUT /objectives/settings`: the one filter the page last saved,
 * empty until it saves one. `POST /objectives/__stub/clear-filter` empties it, so a test
 * opening `/objectives` bare isn't sent to what an earlier test chose.
 */
export class ObjectivesFilterStub {
  private filter: StubFilter = emptyFilter;

  reset(): void {
    this.filter = emptyFilter;
  }

  /** The stub's answer when `pathname` is one of the filter's routes, `null` for any other. */
  answer(props: {
    pathname: string;
    method: string;
    body: string;
  }): { status: number; body: object } | null {
    if (props.pathname === '/objectives/__stub/clear-filter') {
      this.reset();
      return { status: 200, body: this.filter };
    }
    if (props.pathname !== '/objectives/settings') return null;

    if (props.method === 'PUT') {
      this.filter = filterBodySchema.parse(JSON.parse(props.body || '{}'));
    }
    return { status: 200, body: this.filter };
  }
}
