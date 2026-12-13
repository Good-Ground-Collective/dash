/** The browser tab title for a page, led by the Needs you count while anything is waiting. */
export class PageTitleWording {
  static of({ title, count }: { title: string; count: number }): string {
    const prefix = count > 0 ? `(${count}) ` : '';
    return `${prefix}${title} · Dash`;
  }
}
