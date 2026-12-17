const CAIRO_TIMEZONE = 'Africa/Cairo';

const cairoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getCairoParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = cairoFormatter.formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  const rawHour = Number(byType.get('hour'));
  return {
    year: Number(byType.get('year')),
    month: Number(byType.get('month')),
    day: Number(byType.get('day')),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(byType.get('minute')),
    second: Number(byType.get('second')),
  };
}

function getCairoOffsetMs(utcGuessMs: number): number {
  const parts = getCairoParts(new Date(utcGuessMs));
  const cairoAsUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return cairoAsUtcMs - utcGuessMs;
}

function cairoMidnightToUtc(year: number, month: number, day: number): Date {
  const targetUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const firstGuess = targetUtcMs - getCairoOffsetMs(targetUtcMs);
  const refined = targetUtcMs - getCairoOffsetMs(firstGuess);
  return new Date(refined);
}

/**
 * Returns [dayStartUtc, dayEndUtc) for the Africa/Cairo calendar day containing `at`.
 */
export function getCairoDayBoundsUtc(at: Date): {
  readonly dayStartUtc: Date;
  readonly dayEndUtc: Date;
} {
  const { year, month, day } = getCairoParts(at);
  const dayStartUtc = cairoMidnightToUtc(year, month, day);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1));
  const dayEndUtc = cairoMidnightToUtc(
    nextDate.getUTCFullYear(),
    nextDate.getUTCMonth() + 1,
    nextDate.getUTCDate(),
  );

  return { dayStartUtc, dayEndUtc };
}
