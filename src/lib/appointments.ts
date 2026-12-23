import type { SupabaseClient } from '@supabase/supabase-js';

export type AppointmentRow = Record<string, unknown>;

export type StatusKey = 'confirmed' | 'pending' | 'completed' | 'cancelled' | 'noShow' | 'other';

export type StatusInfo = { key: StatusKey; label: string; tone: string };

export type Appointment = {
  id: string;
  patientName: string;
  phone: string;
  dateValue: Date | null;
  dateText: string;
  timeText: string;
  service: string;
  doctor: string;
  statusRaw: string;
  status: StatusInfo;
  notes: string;
  raw: AppointmentRow;
};

export type AppointmentsResult = {
  rows: Appointment[];
  columns: string[];
  error: string | null;
};

const TABLE = 'appointments';
const MAX_ROWS = 500;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_\-.\u0640]+/g, '');
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** Finds the first column whose normalized name exactly matches a candidate. */
function pickExact(row: AppointmentRow, candidates: string[]): string | null {
  const normalized = new Map<string, string>();
  for (const key of Object.keys(row)) normalized.set(normalizeKey(key), key);
  for (const candidate of candidates) {
    const key = normalized.get(candidate);
    if (key !== undefined && asText(row[key]) !== '') return key;
  }
  for (const candidate of candidates) {
    const key = normalized.get(candidate);
    if (key !== undefined) return key;
  }
  return null;
}

/** Falls back to a substring match for unexpected column names (e.g. name_ar). */
function pickLoose(row: AppointmentRow, fragments: string[], exclude: string[] = []): string | null {
  const keys = Object.keys(row);
  for (const key of keys) {
    const nk = normalizeKey(key);
    if (exclude.some((ex) => nk.includes(ex))) continue;
    if (fragments.some((f) => nk.startsWith(f) || nk.endsWith(f))) {
      if (asText(row[key]) !== '') return key;
    }
  }
  return null;
}

function valueOf(row: AppointmentRow, key: string | null): unknown {
  return key ? row[key] : undefined;
}

export function getStatusInfo(rawStatus: string): StatusInfo {
  const s = rawStatus.toLowerCase().replace(/[\s_\-]+/g, '');
  if (!s) return { key: 'other', label: 'غير محدّد', tone: 'neutral' };
  if (s.includes('noshow') || s.includes('nohow') || s.includes('غائب') || s.includes('لميحضر'))
    return { key: 'noShow', label: 'لم تحضر', tone: 'danger' };
  if (s.includes('cancel') || s.includes('ملغ')) return { key: 'cancelled', label: 'ملغي', tone: 'danger' };
  if (s.includes('complete') || s.includes('done') || s.includes('finished') || s.includes('مكتمل') || s.includes('منجز'))
    return { key: 'completed', label: 'مكتمل', tone: 'success' };
  if (s.includes('confirm') || s.includes('مؤكد') || s.includes('مثبت'))
    return { key: 'confirmed', label: 'مؤكد', tone: 'info' };
  if (s.includes('pending') || s.includes('wait') || s.includes('unconfirmed') || s.includes('انتظار') || s.includes('معلق') || s.includes('جديد'))
    return { key: 'pending', label: 'قيد الانتظار', tone: 'warning' };
  if (s.includes('resched') || s.includes('معاد')) return { key: 'pending', label: 'إعادة جدولة', tone: 'warning' };
  return { key: 'other', label: rawStatus, tone: 'neutral' };
}

function parseDateTime(dateRaw: unknown, timeRaw: unknown): Date | null {
  const dateText = asText(dateRaw);
  const timeText = asText(timeRaw);
  if (!dateText) return null;

  // Full ISO timestamp in the date column.
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dateText)) {
    const d = new Date(dateText);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // PostgreSQL date (YYYY-MM-DD) plus an optional time column.
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    const timePart = /^\d{1,2}:\d{2}(:\d{2})?/.test(timeText) ? timeText : '00:00';
    const d = new Date(`${dateText}T${timePart}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Arabic or locale formatted date text is shown as-is instead of guessing.
  return null;
}

const dateFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  hour: '2-digit',
  minute: '2-digit',
});

function mapRow(row: AppointmentRow, index: number): Appointment {
  const nameKey =
    pickExact(row, ['patientname', 'fullname', 'clientname', 'customername', 'name', 'patient', 'اسمالمريضة', 'اسمالمريض', 'الاسم']) ??
    pickLoose(row, ['name'], ['username', 'doctorname', 'servicename']);

  const phoneKey =
    pickExact(row, ['phone', 'patientphone', 'mobile', 'phonenumber', 'whatsapp', 'telephone', 'contact', 'الجوال', 'الهاتف', 'رقمالجوال', 'رقمالهاتف']) ??
    pickLoose(row, ['phone', 'mobile'], ['doctorphone']);

  const dateKey =
    pickExact(row, ['appointmentdate', 'appointmentat', 'scheduledat', 'startsat', 'startat', 'datetime', 'date', 'appointmentday', 'day', 'التاريخ', 'تاريخالموعد']);

  const timeKey =
    pickExact(row, ['appointmenttime', 'time', 'slot', 'startsat', 'starttime', 'الوقت', 'وقتالموعد']);

  const serviceKey =
    pickExact(row, ['service', 'servicename', 'treatment', 'procedure', 'appointmenttype', 'type', 'purpose', 'reason', 'الخدمة', 'نوعالموعد']) ??
    pickLoose(row, ['service', 'treat'], []);

  const doctorKey =
    pickExact(row, ['doctor', 'doctorname', 'practitioner', 'specialist', 'provider', 'الطبيب', 'الطبيبة']) ??
    pickLoose(row, ['doctor', 'practition'], []);

  const statusKey = pickExact(row, ['status', 'state', 'appointmentstatus', 'bookingstatus', 'الحالة']);

  const notesKey = pickExact(row, ['notes', 'note', 'comments', 'comment', 'description', 'ملاحظات']) ?? pickLoose(row, ['note'], []);

  const dateRaw = valueOf(row, dateKey);
  const timeRaw = valueOf(row, timeKey && timeKey !== dateKey ? timeKey : null);
  const dateValue = parseDateTime(dateRaw, timeRaw);

  let dateText = '';
  let timeText = '';
  if (dateValue) {
    dateText = dateFormatter.format(dateValue);
    timeText = timeFormatter.format(dateValue);
  } else {
    dateText = asText(dateRaw);
    timeText = asText(timeRaw);
  }

  const statusRaw = asText(valueOf(row, statusKey));
  const idRaw = asText(row.id ?? row.uuid ?? row.appointment_id ?? row.appointmentid);

  return {
    id: idRaw || `row-${index}`,
    patientName: asText(valueOf(row, nameKey)) || '—',
    phone: asText(valueOf(row, phoneKey)),
    dateValue,
    dateText: dateText || '—',
    timeText: timeText || '—',
    service: asText(valueOf(row, serviceKey)),
    doctor: asText(valueOf(row, doctorKey)),
    statusRaw,
    status: getStatusInfo(statusRaw),
    notes: asText(valueOf(row, notesKey)),
    raw: row,
  };
}

function translateQueryError(error: { code?: string; message?: string }): string {
  const code = error.code || '';
  const message = error.message || '';
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST204' || /does not exist|not find the table|schema cache/i.test(message)) {
    return 'لم يتم العثور على جدول باسم appointments في قاعدة البيانات المرتبطة. تأكّد من اسم الجدول وصلاحيات القراءة (RLS) للحساب.';
  }
  if (code === '42501' || /permission denied|row-level security/i.test(message)) {
    return 'لا يملك هذا الحساب صلاحية قراءة جدول المواعيد. تحقّق من سياسات RLS الخاصة بالقراءة للموظفين.';
  }
  if (code === 'PGRST301' || code === '401' || /jwt/i.test(message)) {
    return 'انتهت صلاحية الجلسة. يُرجى تسجيل الدخول مرة أخرى.';
  }
  return `تعذّر تحميل المواعيد: ${message || 'خطأ غير معروف'}`;
}

/**
 * Read-only fetch of existing appointments. This module only ever performs
 * SELECT statements; it never inserts, updates, deletes or alters schema.
 */
export async function fetchAppointments(supabase: SupabaseClient): Promise<AppointmentsResult> {
  try {
    const { data, error } = await supabase.from(TABLE).select('*').limit(MAX_ROWS);
    if (error) {
      return { rows: [], columns: [], error: translateQueryError(error) };
    }

    const rawRows = (Array.isArray(data) ? data : []) as AppointmentRow[];
    const columns = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];
    const rows = rawRows.map(mapRow).sort((a, b) => {
      if (a.dateValue && b.dateValue) return b.dateValue.getTime() - a.dateValue.getTime();
      if (a.dateValue) return -1;
      if (b.dateValue) return 1;
      return a.patientName.localeCompare(b.patientName, 'ar');
    });

    return { rows, columns, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { rows: [], columns: [], error: `تعذّر الاتصال بقاعدة البيانات: ${message}` };
  }
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

export function formatDateTimeFull(value: Date | null, fallback: string): string {
  if (!value) return fallback;
  return `${dateFormatter.format(value)} — ${timeFormatter.format(value)}`;
}
