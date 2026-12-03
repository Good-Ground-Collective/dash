import { describe, expect, it } from 'vitest';
import { SnoozeTimes } from '#lib/review-queue/snooze-times.ts';

class Options {
  static at(props: { now: string; timeZone: string }) {
    const [twoHours, tomorrow, monday] = SnoozeTimes.options({
      now: new Date(props.now),
      timeZone: props.timeZone,
    }).map((option) => option.until.toISOString());
    return {
      twoHours: twoHours ?? '',
      tomorrow: tomorrow ?? '',
      monday: monday ?? '',
    };
  }
}

describe('SnoozeTimes.options on the calendar', () => {
  it('offers 2 hours, Tomorrow and Monday, in that order', () => {
    const options = SnoozeTimes.options({
      now: new Date('2026-12-03T10:00:00Z'),
      timeZone: 'UTC',
    });

    expect(options.map((option) => option.label)).toEqual([
      '2 hours',
      'Tomorrow',
      'Monday',
    ]);
  });

  it('counts 2 hours from now and puts the mornings at 9:00', () => {
    expect(
      Options.at({ now: '2026-12-03T10:15:00Z', timeZone: 'UTC' }),
    ).toEqual({
      twoHours: '2026-12-03T12:15:00.000Z',
      tomorrow: '2026-12-04T09:00:00.000Z',
      monday: '2026-12-07T09:00:00.000Z',
    });
  });

  it('moves tomorrow to the next day when now is just before midnight', () => {
    expect(
      Options.at({ now: '2026-12-03T23:50:00Z', timeZone: 'UTC' }),
    ).toEqual({
      twoHours: '2026-12-04T01:50:00.000Z',
      tomorrow: '2026-12-04T09:00:00.000Z',
      monday: '2026-12-07T09:00:00.000Z',
    });
  });

  it('is a week ahead when today is Monday', () => {
    expect(
      Options.at({ now: '2026-12-07T10:00:00Z', timeZone: 'UTC' }),
    ).toMatchObject({
      tomorrow: '2026-12-08T09:00:00.000Z',
      monday: '2026-12-14T09:00:00.000Z',
    });
  });

  it('is the next day when today is Sunday', () => {
    expect(
      Options.at({ now: '2026-12-06T10:00:00Z', timeZone: 'UTC' }),
    ).toMatchObject({
      tomorrow: '2026-12-07T09:00:00.000Z',
      monday: '2026-12-07T09:00:00.000Z',
    });
  });
});

describe('SnoozeTimes.options in a time zone', () => {
  it('reads the day and the 9:00 in the viewer’s time zone, behind UTC', () => {
    expect(
      Options.at({ now: '2026-12-03T03:00:00Z', timeZone: 'America/New_York' }),
    ).toEqual({
      twoHours: '2026-12-03T05:00:00.000Z',
      tomorrow: '2026-12-03T14:00:00.000Z',
      monday: '2026-12-07T14:00:00.000Z',
    });
  });

  it('reads the day and the 9:00 in the viewer’s time zone, ahead of UTC', () => {
    expect(
      Options.at({ now: '2026-12-03T23:30:00Z', timeZone: 'Asia/Tokyo' }),
    ).toMatchObject({
      tomorrow: '2026-12-05T00:00:00.000Z',
      monday: '2026-12-07T00:00:00.000Z',
    });
  });

  it('keeps 9:00 local across the end of daylight saving time', () => {
    expect(
      Options.at({ now: '2026-10-31T16:00:00Z', timeZone: 'America/New_York' }),
    ).toMatchObject({
      tomorrow: '2026-11-01T14:00:00.000Z',
      monday: '2026-11-02T14:00:00.000Z',
    });
  });

  it('counts 2 hours of real time across the daylight saving change', () => {
    expect(
      Options.at({ now: '2026-11-01T05:30:00Z', timeZone: 'America/New_York' })
        .twoHours,
    ).toBe('2026-11-01T07:30:00.000Z');
  });
});

describe('SnoozeTimes.clockLabel', () => {
  it('shows the weekday and time in the viewer’s time zone', () => {
    expect(
      SnoozeTimes.clockLabel({
        until: new Date('2026-12-04T14:00:00Z'),
        timeZone: 'America/New_York',
      }),
    ).toBe('Fri 9:00 AM');
  });
});
