import type { Env, HolidayStore } from '../src/types.js';

export const SJIS_BYTES: Record<string, number[]> = {
  '国民の祝日・休日月日,国民の祝日・休日名称': [
    0x8d, 0x91, 0x96, 0xaf, 0x82, 0xcc, 0x8f, 0x6a, 0x93, 0xfa, 0x81, 0x45,
    0x8b, 0x78, 0x93, 0xfa, 0x8c, 0x8e, 0x93, 0xfa, 0x2c, 0x8d, 0x91, 0x96,
    0xaf, 0x82, 0xcc, 0x8f, 0x6a, 0x93, 0xfa, 0x81, 0x45, 0x8b, 0x78, 0x93,
    0xfa, 0x96, 0xbc, 0x8f, 0xcc,
  ],
  '元日': [0x8c, 0xb3, 0x93, 0xfa],
  '成人の日': [0x90, 0xac, 0x90, 0x6c, 0x82, 0xcc, 0x93, 0xfa],
  '建国記念の日': [0x8c, 0x9a, 0x8d, 0x91, 0x8b, 0x4c, 0x94, 0x4f, 0x82, 0xcc, 0x93, 0xfa],
  '天皇誕生日': [0x93, 0x56, 0x8d, 0x63, 0x92, 0x61, 0x90, 0xb6, 0x93, 0xfa],
  '春分の日': [0x8f, 0x74, 0x95, 0xaa, 0x82, 0xcc, 0x93, 0xfa],
  '昭和の日': [0x8f, 0xba, 0x98, 0x61, 0x82, 0xcc, 0x93, 0xfa],
  '憲法記念日': [0x8c, 0x9b, 0x96, 0x40, 0x8b, 0x4c, 0x94, 0x4f, 0x93, 0xfa],
  'みどりの日': [0x82, 0xdd, 0x82, 0xc7, 0x82, 0xe8, 0x82, 0xcc, 0x93, 0xfa],
  'こどもの日': [0x82, 0xb1, 0x82, 0xc7, 0x82, 0xe0, 0x82, 0xcc, 0x93, 0xfa],
  '海の日': [0x8a, 0x43, 0x82, 0xcc, 0x93, 0xfa],
  '山の日': [0x8e, 0x52, 0x82, 0xcc, 0x93, 0xfa],
  '敬老の日': [0x8c, 0x68, 0x98, 0x56, 0x82, 0xcc, 0x93, 0xfa],
  '秋分の日': [0x8f, 0x48, 0x95, 0xaa, 0x82, 0xcc, 0x93, 0xfa],
  'スポーツの日': [0x83, 0x58, 0x83, 0x7c, 0x81, 0x5b, 0x83, 0x63, 0x82, 0xcc, 0x93, 0xfa],
  '文化の日': [0x95, 0xb6, 0x89, 0xbb, 0x82, 0xcc, 0x93, 0xfa],
  '勤労感謝の日': [0x8b, 0xce, 0x98, 0x4a, 0x8a, 0xb4, 0x8e, 0xd3, 0x82, 0xcc, 0x93, 0xfa],
};

function encodeAscii(str: string): number[] {
  return [...str].map((ch) => ch.charCodeAt(0));
}

export function buildShiftJisCsvBuffer(
  rows: Array<[string, keyof typeof SJIS_BYTES]>,
  options: { includeHeader?: boolean; crlf?: boolean } = {},
): ArrayBuffer {
  const includeHeader = options.includeHeader ?? true;
  const eol = options.crlf === false ? [0x0a] : [0x0d, 0x0a];
  const bytes: number[] = [];

  if (includeHeader) {
    bytes.push(...SJIS_BYTES['国民の祝日・休日月日,国民の祝日・休日名称']!, ...eol);
  }
  for (const [date, name] of rows) {
    bytes.push(...encodeAscii(`${date},`), ...SJIS_BYTES[name]!, ...eol);
  }
  return new Uint8Array(bytes).buffer;
}

/**
 * Generates a realistic Shift_JIS CSV buffer with >= 500 unique holiday rows across 1955-2027.
 */
export function buildLargeShiftJisCsvBuffer(): ArrayBuffer {
  const rows: Array<[string, keyof typeof SJIS_BYTES]> = [];
  const fixedDates: Array<[number, number, keyof typeof SJIS_BYTES]> = [
    [1, 1, '元日'],
    [1, 15, '成人の日'],
    [2, 11, '建国記念の日'],
    [3, 21, '春分の日'],
    [4, 29, '昭和の日'],
    [5, 3, '憲法記念日'],
    [5, 4, 'みどりの日'],
    [5, 5, 'こどもの日'],
    [11, 3, '文化の日'],
    [11, 23, '勤労感謝の日'],
  ];

  for (let year = 1955; year <= 2027; year++) {
    for (const [m, d, name] of fixedDates) {
      rows.push([`${year}/${m}/${d}`, name]);
    }
  }
  return buildShiftJisCsvBuffer(rows);
}

export class MemoryKV {
  private store = new Map<string, string>();
  public putCount = 0;

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async put(key: string, value: string): Promise<void> {
    this.putCount++;
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  seed(key: string, value: string): void {
    this.store.set(key, value);
  }

  asNamespace(): KVNamespace {
    return this as unknown as KVNamespace;
  }
}

export function createTestEnv(initialStore?: HolidayStore): { kv: MemoryKV; env: Env } {
  const kv = new MemoryKV();
  if (initialStore) {
    kv.seed('holidays:v1', JSON.stringify(initialStore));
  }
  return {
    kv,
    env: { SHUKUJITSU_KV: kv.asNamespace() },
  };
}

export const SAMPLE_STORE: HolidayStore = {
  holidays: {
    '2025-11-23': '勤労感謝の日',
    '2026-01-01': '元日',
    '2026-01-12': '成人の日',
    '2026-02-11': '建国記念の日',
    '2026-02-23': '天皇誕生日',
    '2026-03-20': '春分の日',
    '2026-04-29': '昭和の日',
    '2026-05-03': '憲法記念日',
    '2026-05-04': 'みどりの日',
    '2026-05-05': 'こどもの日',
    '2026-11-03': '文化の日',
    '2026-11-23': '勤労感謝の日',
    '2027-01-01': '元日',
    '2027-01-11': '成人の日',
  },
  etag: '"5422-649cc6d5b552a"',
  lastModified: 'Mon, 02 Feb 2026 00:30:17 GMT',
  syncedAt: '2026-12-11T00:05:00.000Z',
  sourceUrl: 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv',
  count: 14,
  minDate: '2025-11-23',
  maxDate: '2027-01-11',
};
