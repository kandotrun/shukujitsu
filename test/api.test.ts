import { describe, expect, it, vi } from 'vitest';
import worker, { CACHE_LONG, CACHE_SHORT, createApp } from '../src/index.js';
import {
  SAMPLE_STORE,
  buildLargeShiftJisCsvBuffer,
  createTestEnv,
} from './helpers.js';

describe('API endpoints', () => {
  const fixedNow = () => new Date('2026-12-11T05:00:00.000Z'); // 2026-12-11 14:00:00 JST

  it('GET / returns Japanese HTML docs by default and JSON directory with Accept: application/json', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    const htmlRes = await app.request('/', {}, env);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(htmlRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(htmlRes.headers.get('cache-control')).toBe(CACHE_LONG);
    const html = await htmlRes.text();
    expect(html).toContain('shukujitsu.2-38.com');
    expect(html).toContain('https://shukujitsu.2-38.com/v1/holidays/2026');
    expect(html).toContain('内閣府');

    const jsonRes = await app.request(
      '/',
      { headers: { Accept: 'application/json' } },
      env,
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
    const dir = (await jsonRes.json()) as { baseUrl: string; endpoints: unknown[] };
    expect(dir.baseUrl).toBe('https://shukujitsu.2-38.com');
    expect(dir.endpoints.length).toBeGreaterThanOrEqual(7);
  });

  it('GET /v1/holidays and /v1/holidays.json support range filtering, array format, and validation', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    const res = await app.request('/v1/holidays', {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_LONG);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual(SAMPLE_STORE.holidays);

    const aliasRes = await app.request('/v1/holidays.json', {}, env);
    expect(aliasRes.status).toBe(200);
    expect(await aliasRes.json()).toEqual(SAMPLE_STORE.holidays);

    const rangeRes = await app.request(
      '/v1/holidays?from=2026-04-01&to=2026-05-31&format=array',
      {},
      env,
    );
    expect(rangeRes.status).toBe(200);
    expect(await rangeRes.json()).toEqual([
      { date: '2026-04-29', name: '昭和の日' },
      { date: '2026-05-03', name: '憲法記念日' },
      { date: '2026-05-04', name: 'みどりの日' },
      { date: '2026-05-05', name: 'こどもの日' },
    ]);

    // Invalid params -> 400
    expect((await app.request('/v1/holidays?from=2026-02-30', {}, env)).status).toBe(400);
    expect((await app.request('/v1/holidays?to=invalid', {}, env)).status).toBe(400);
    expect(
      (await app.request('/v1/holidays?from=2026-06-01&to=2026-05-01', {}, env)).status,
    ).toBe(400);
    expect((await app.request('/v1/holidays?format=xml', {}, env)).status).toBe(400);
  });

  it('GET /v1/holidays/:year accepts 2026 and 2026.json, supports format=array, and rejects invalid years', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    const res = await app.request('/v1/holidays/2027', {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CACHE_LONG);
    expect(await res.json()).toEqual({
      '2027-01-01': '元日',
      '2027-01-11': '成人の日',
    });

    const jsonExtRes = await app.request('/v1/holidays/2027.json?format=array', {}, env);
    expect(jsonExtRes.status).toBe(200);
    expect(await jsonExtRes.json()).toEqual([
      { date: '2027-01-01', name: '元日' },
      { date: '2027-01-11', name: '成人の日' },
    ]);

    expect((await app.request('/v1/holidays/26', {}, env)).status).toBe(400);
    expect((await app.request('/v1/holidays/abc', {}, env)).status).toBe(400);
    expect((await app.request('/v1/holidays/2026.xml', {}, env)).status).toBe(400);
  });

  it('GET /v1/check handles holidays, weekends, weekdays, default JST date, and invalid dates', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    // Weekday holiday: 2027-01-01 (Fri, 元日)
    const holidayRes = await app.request('/v1/check?date=2027-01-01', {}, env);
    expect(holidayRes.status).toBe(200);
    expect(holidayRes.headers.get('cache-control')).toBe(CACHE_LONG);
    expect(await holidayRes.json()).toEqual({
      date: '2027-01-01',
      dayOfWeek: 'Fri',
      dayOfWeekJa: '金',
      isWeekend: false,
      isHoliday: true,
      holidayName: '元日',
      isBusinessDay: false,
    });

    // Weekend non-holiday: 2027-01-02 (Sat)
    const weekendRes = await app.request('/v1/check?date=2027-01-02', {}, env);
    expect(await weekendRes.json()).toEqual({
      date: '2027-01-02',
      dayOfWeek: 'Sat',
      dayOfWeekJa: '土',
      isWeekend: true,
      isHoliday: false,
      holidayName: null,
      isBusinessDay: false,
    });

    // Weekend holiday: 2026-05-03 (Sun, 憲法記念日)
    const weekendHolidayRes = await app.request('/v1/check?date=2026-05-03', {}, env);
    expect(await weekendHolidayRes.json()).toEqual({
      date: '2026-05-03',
      dayOfWeek: 'Sun',
      dayOfWeekJa: '日',
      isWeekend: true,
      isHoliday: true,
      holidayName: '憲法記念日',
      isBusinessDay: false,
    });

    // Regular business day: 2027-01-04 (Mon)
    const bizRes = await app.request('/v1/check?date=2027-01-04', {}, env);
    expect(await bizRes.json()).toEqual({
      date: '2027-01-04',
      dayOfWeek: 'Mon',
      dayOfWeekJa: '月',
      isWeekend: false,
      isHoliday: false,
      holidayName: null,
      isBusinessDay: true,
    });

    // Default date (JST today = 2026-12-11, Fri) uses short Cache-Control
    const defaultRes = await app.request('/v1/check', {}, env);
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get('cache-control')).toBe(CACHE_SHORT);
    expect(await defaultRes.json()).toEqual({
      date: '2026-12-11',
      dayOfWeek: 'Fri',
      dayOfWeekJa: '金',
      isWeekend: false,
      isHoliday: false,
      holidayName: null,
      isBusinessDay: true,
    });

    // Invalid real calendar dates -> 400
    expect((await app.request('/v1/check?date=2026-02-30', {}, env)).status).toBe(400);
    expect((await app.request('/v1/check?date=2026-02-29', {}, env)).status).toBe(400);
    expect((await app.request('/v1/check?date=2026-13-01', {}, env)).status).toBe(400);
    // Valid leap day -> 200
    expect((await app.request('/v1/check?date=2024-02-29', {}, env)).status).toBe(200);
  });

  it('GET /v1/next finds next holiday, handles isToday, empty tail, default JST today, and invalid from', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    // Default from = 2026-12-11 -> next is 2027-01-01 (21 days)
    const defaultRes = await app.request('/v1/next', {}, env);
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get('cache-control')).toBe(CACHE_SHORT);
    expect(await defaultRes.json()).toEqual({
      from: '2026-12-11',
      date: '2027-01-01',
      name: '元日',
      daysUntil: 21,
      isToday: false,
    });

    // On a holiday itself -> daysUntil: 0, isToday: true
    const todayHolidayRes = await app.request('/v1/next?from=2027-01-01', {}, env);
    expect(await todayHolidayRes.json()).toEqual({
      from: '2027-01-01',
      date: '2027-01-01',
      name: '元日',
      daysUntil: 0,
      isToday: true,
    });

    // Past maxDate -> { from, next: null }
    const noneRes = await app.request('/v1/next?from=2030-01-01', {}, env);
    expect(await noneRes.json()).toEqual({
      from: '2030-01-01',
      next: null,
    });

    // Invalid from -> 400
    expect((await app.request('/v1/next?from=2026-02-30', {}, env)).status).toBe(400);
  });

  it('GET /v1/meta, /v1/raw.csv, /health, CORS OPTIONS, and 404 behave as specified', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const app = createApp({ now: fixedNow });

    const metaRes = await app.request('/v1/meta', {}, env);
    expect(metaRes.status).toBe(200);
    expect(metaRes.headers.get('cache-control')).toBe(CACHE_LONG);
    expect(await metaRes.json()).toEqual({
      sourceUrl: SAMPLE_STORE.sourceUrl,
      etag: SAMPLE_STORE.etag,
      lastModified: SAMPLE_STORE.lastModified,
      syncedAt: SAMPLE_STORE.syncedAt,
      count: SAMPLE_STORE.count,
      minDate: SAMPLE_STORE.minDate,
      maxDate: SAMPLE_STORE.maxDate,
    });

    const csvRes = await app.request('/v1/raw.csv', {}, env);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(csvRes.headers.get('cache-control')).toBe(CACHE_LONG);
    expect(csvRes.headers.get('access-control-allow-origin')).toBe('*');
    const csv = await csvRes.text();
    const csvLines = csv.trim().split('\n');
    expect(csvLines[0]).toBe('date,name');
    expect(csvLines[1]).toBe('2025-11-23,勤労感謝の日');
    expect(csvLines[csvLines.length - 1]).toBe('2027-01-11,成人の日');

    const healthRes = await app.request('/health', {}, env);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      count: SAMPLE_STORE.count,
      syncedAt: SAMPLE_STORE.syncedAt,
    });

    const optionsRes = await app.request(
      '/v1/holidays',
      {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://example.com',
          'Access-Control-Request-Method': 'GET',
        },
      },
      env,
    );
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get('access-control-allow-origin')).toBe('*');

    const notFoundRes = await app.request('/v1/unknown', {}, env);
    expect(notFoundRes.status).toBe(404);
  });

  it('auto-syncs from upstream on HTTP cold start when KV is empty', async () => {
    const { env } = createTestEnv();
    const csvBuffer = buildLargeShiftJisCsvBuffer();
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(csvBuffer, { status: 200 }));

    const app = createApp({
      now: fixedNow,
      syncOptions: { fetchFn, now: fixedNow },
    });

    const res = await app.request('/health', {}, env);
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({
      ok: true,
      count: 730,
      syncedAt: '2026-12-11T05:00:00.000Z',
    });
  });

  it('scheduled handler triggers sync via ctx.waitUntil', async () => {
    const { env } = createTestEnv(SAMPLE_STORE);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 304 }));

    try {
      const promises: Promise<unknown>[] = [];
      const ctx = {
        waitUntil: (p: Promise<unknown>) => promises.push(p),
        passThroughOnException: () => {},
        props: {},
      } as unknown as ExecutionContext;

      await worker.scheduled({} as ScheduledController, env, ctx);
      await Promise.all(promises);

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
