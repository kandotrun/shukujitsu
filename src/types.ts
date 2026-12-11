export interface Env {
  SHUKUJITSU_KV: KVNamespace;
}

export interface HolidayStore {
  holidays: Record<string, string>;
  etag: string | null;
  lastModified: string | null;
  syncedAt: string;
  sourceUrl: string;
  count: number;
  minDate: string;
  maxDate: string;
}

export interface HolidayEntry {
  date: string;
  name: string;
}

export interface HolidayMeta {
  sourceUrl: string;
  etag: string | null;
  lastModified: string | null;
  syncedAt: string;
  count: number;
  minDate: string;
  maxDate: string;
}

export interface CheckResult {
  date: string;
  dayOfWeek: 'Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat';
  dayOfWeekJa: '日' | '月' | '火' | '水' | '木' | '金' | '土';
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  isBusinessDay: boolean;
}

export type NextHolidayResult =
  | {
      from: string;
      date: string;
      name: string;
      daysUntil: number;
      isToday: boolean;
    }
  | {
      from: string;
      next: null;
    };

export interface AddBusinessDaysResult {
  from: string;
  days: number;
  date: string;
  dayOfWeek: 'Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat';
  dayOfWeekJa: '日' | '月' | '火' | '水' | '木' | '金' | '土';
  skippedHolidays: HolidayEntry[];
  skippedWeekends: number;
}
