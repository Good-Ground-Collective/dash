import { describe, expect, it } from 'vitest';
import {
  ChatScrollPinSvelte,
  type ScrolledList,
} from '#lib/tasks/chat/chat-scroll-pin.svelte.ts';

/** A 400 px window over a transcript of `height` px, scrolled to `top`. */
class Lists {
  static of(height: number, top = 0): ScrolledList {
    return { scrollHeight: height, clientHeight: 400, scrollTop: top };
  }

  static grow(list: ScrolledList, by: number): ScrolledList {
    return { ...list, scrollHeight: list.scrollHeight + by };
  }
}

describe('ChatScrollPinSvelte', () => {
  it('starts at the newest line and follows each new one', () => {
    const pin = new ChatScrollPinSvelte();
    const list = Lists.of(1000);

    pin.settle(list);
    expect(list.scrollTop).toBe(600);

    const longer = Lists.grow(list, 50);
    pin.settle(longer);
    expect(longer.scrollTop).toBe(650);
  });

  it('stays put once the owner scrolls up, and pins again at the bottom', () => {
    const pin = new ChatScrollPinSvelte();
    const list = Lists.of(1000);
    pin.settle(list);

    list.scrollTop = 200;
    pin.scrolled(list);
    const longer = Lists.grow(list, 100);
    pin.settle(longer);
    expect(longer.scrollTop).toBe(200);

    longer.scrollTop = 690;
    pin.scrolled(longer);
    const longest = Lists.grow(longer, 100);
    pin.settle(longest);
    expect(longest.scrollTop).toBe(800);
  });

  it('stays pinned when lines arrive before its own scroll is reported', () => {
    const pin = new ChatScrollPinSvelte();
    const list = Lists.of(1000);
    pin.settle(list);

    const longer = Lists.grow(list, 300);
    pin.scrolled(longer);
    pin.settle(longer);

    expect(longer.scrollTop).toBe(900);
  });
});
