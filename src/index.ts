import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  diffDays,
  getDayOfWeekInfo,
  getTodayInJst,
  isValidIsoDate,
  isValidYear,
} from './date.js';
import { buildApiDirectory, renderDocsHtml } from './html.js';
import { getHolidaysStore, syncHolidays, type SyncOptions } from './sync.js';
import type {
  CheckResult,
  Env,
  HolidayEntry,
  HolidayMeta,
  NextHolidayResult,
} from './types.js';

export const CACHE_LONG =
  'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';
export const CACHE_SHORT = 'public, max-age=300, s-maxage=300';

export interface AppOptions {
  syncOptions?: SyncOptions;
  now?: () => Date;
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatHolidaysResponse(
  holidays: Record<string, string>,
  format: string | undefined,
): { ok: true; body: Record<string, string> | HolidayEntry[] } | { ok: false; error: string } {
  if (format === undefined || format === 'object') {
    return { ok: true, body: holidays };
  }
  if (format === 'array') {
    const arr: HolidayEntry[] = Object.entries(holidays).map(([date, name]) => ({
      date,
      name,
    }));
    return { ok: true, body: arr };
  }
  return { ok: false, error: 'Invalid format parameter. Expected "array" or "object".' };
}

function prefersJson(acceptHeader: string | undefined): boolean {
  if (!acceptHeader) return false;
  const lower = acceptHeader.toLowerCase();
  return lower.includes('application/json') && !lower.includes('text/html');
}

export function createApp(options: AppOptions = {}) {
  const app = new Hono<{ Bindings: Env }>();
  const now = options.now ?? (() => new Date());

  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'HEAD', 'OPTIONS'],
    }),
  );

  app.get('/', (c) => {
    c.header('Cache-Control', CACHE_LONG);
    if (prefersJson(c.req.header('Accept'))) {
      return c.json(buildApiDirectory());
    }
    return c.html(renderDocsHtml());
  });

  const handleHolidaysList = async (c: Context<{ Bindings: Env }>) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    const format = c.req.query('format');

    if (from !== undefined && !isValidIsoDate(from)) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid "from" parameter. Expected a valid YYYY-MM-DD date.' },
        400,
      );
    }
    if (to !== undefined && !isValidIsoDate(to)) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid "to" parameter. Expected a valid YYYY-MM-DD date.' },
        400,
      );
    }
    if (from !== undefined && to !== undefined && from > to) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid date range: "from" must be less than or equal to "to".' },
        400,
      );
    }

    const store = await getHolidaysStore(c.env, options.syncOptions);
    const filtered: Record<string, string> = {};
    for (const [date, name] of Object.entries(store.holidays)) {
      if (from && date < from) continue;
      if (to && date > to) continue;
      filtered[date] = name;
    }

    const formatted = formatHolidaysResponse(filtered, format);
    if (!formatted.ok) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: formatted.error }, 400);
    }

    c.header('Cache-Control', CACHE_LONG);
    return c.json(formatted.body);
  };

  app.get('/v1/holidays', handleHolidaysList);
  app.get('/v1/holidays.json', handleHolidaysList);

  app.get('/v1/holidays/:year', async (c) => {
    const rawYear = c.req.param('year');
    const year = rawYear.endsWith('.json') ? rawYear.slice(0, -5) : rawYear;
    const format = c.req.query('format');

    if (!isValidYear(year)) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid year parameter. Expected a 4-digit year (e.g. 2026).' },
        400,
      );
    }

    const store = await getHolidaysStore(c.env, options.syncOptions);
    const prefix = `${year}-`;
    const filtered: Record<string, string> = {};
    for (const [date, name] of Object.entries(store.holidays)) {
      if (date.startsWith(prefix)) {
        filtered[date] = name;
      }
    }

    const formatted = formatHolidaysResponse(filtered, format);
    if (!formatted.ok) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: formatted.error }, 400);
    }

    c.header('Cache-Control', CACHE_LONG);
    return c.json(formatted.body);
  });

  app.get('/v1/check', async (c) => {
    const dateParam = c.req.query('date');
    const isExplicitDate = dateParam !== undefined;
    const date = isExplicitDate ? dateParam : getTodayInJst(now());

    if (!isValidIsoDate(date)) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid "date" parameter. Expected a valid YYYY-MM-DD date.' },
        400,
      );
    }

    const store = await getHolidaysStore(c.env, options.syncOptions);
    const { dayOfWeek, dayOfWeekJa, isWeekend } = getDayOfWeekInfo(date);
    const holidayName = store.holidays[date] ?? null;
    const isHoliday = holidayName !== null;
    const result: CheckResult = {
      date,
      dayOfWeek,
      dayOfWeekJa,
      isWeekend,
      isHoliday,
      holidayName,
      isBusinessDay: !isWeekend && !isHoliday,
    };

    c.header('Cache-Control', isExplicitDate ? CACHE_LONG : CACHE_SHORT);
    return c.json(result);
  });

  app.get('/v1/next', async (c) => {
    const fromParam = c.req.query('from');
    const from = fromParam !== undefined ? fromParam : getTodayInJst(now());

    if (!isValidIsoDate(from)) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { error: 'Invalid "from" parameter. Expected a valid YYYY-MM-DD date.' },
        400,
      );
    }

    const store = await getHolidaysStore(c.env, options.syncOptions);
    let found: [string, string] | null = null;
    for (const [date, name] of Object.entries(store.holidays)) {
      if (date >= from) {
        found = [date, name];
        break;
      }
    }

    c.header('Cache-Control', CACHE_SHORT);
    if (!found) {
      const empty: NextHolidayResult = { from, next: null };
      return c.json(empty);
    }

    const [date, name] = found;
    const result: NextHolidayResult = {
      from,
      date,
      name,
      daysUntil: diffDays(from, date),
      isToday: date === from,
    };
    return c.json(result);
  });

  app.get('/v1/meta', async (c) => {
    const store = await getHolidaysStore(c.env, options.syncOptions);
    const meta: HolidayMeta = {
      sourceUrl: store.sourceUrl,
      etag: store.etag,
      lastModified: store.lastModified,
      syncedAt: store.syncedAt,
      count: store.count,
      minDate: store.minDate,
      maxDate: store.maxDate,
    };
    c.header('Cache-Control', CACHE_LONG);
    return c.json(meta);
  });

  app.get('/v1/raw.csv', async (c) => {
    const store = await getHolidaysStore(c.env, options.syncOptions);
    const lines = ['date,name'];
    for (const [date, name] of Object.entries(store.holidays)) {
      lines.push(`${date},${escapeCsvField(name)}`);
    }
    const csv = `${lines.join('\n')}\n`;
    return c.body(csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Cache-Control': CACHE_LONG,
    });
  });

  app.get('/health', async (c) => {
    const store = await getHolidaysStore(c.env, options.syncOptions);
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: true,
      count: store.count,
      syncedAt: store.syncedAt,
    });
  });

  app.notFound((c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ error: 'Not Found' }, 404);
  });

  app.onError((err, c) => {
    console.error('Unhandled error:', err);
    c.header('Cache-Control', 'no-store');
    return c.json({ error: 'Internal Server Error' }, 500);
  });

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(syncHolidays(env));
  },
};
