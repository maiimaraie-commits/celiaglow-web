import type { SupabaseClient } from '@supabase/supabase-js';
import { formatDbError, type DbErrorLike } from './appointmentForm';

export type AppointmentRow = Record<string, unknown>;

export type StatusKey = 'booked' | 'confirmed' | 'pending' | 'completed' | 'cancelled' | 'noShow' | 'other';

export type StatusInfo = { key: StatusKey; label: string; tone: string };

export type Appointment = {
  id: string;
  clientId: string;
  patientName: string;
  phone: string;
  dateValue: Date | null;
  dateText: string;
  timeText: string;
  service: string;
  statusRaw: string;
  status: StatusInfo;
  notes: string;
  raw: AppointmentRow;
};

export type AppointmentsResult = {
  rows: Appointment[];
  columns: string[];
  error: string | null;
  clientsError: string | null;
};

const TABLE = 'appointments';
const CLIENTS_TABLE = 'clients';
const MAX_ROWS = 500;
const CLIENT_ID_BATCH = 50;

export type ClientLookup = { fullName: string; phone: string };

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function getStatusInfo(rawStatus: string): StatusInfo {
  const trimmed = rawStatus.trim();
  const s = trimmed.toLowerCase().replace(/[\s_\-]+/g, '');
  if (!s) return { key: 'other', label: 'غير محدّد', tone: 'neutral' };
  if (s.includes('noshow') || s.includes('nohow') || s.includes('غائب') || s.includes('لميحضر'))
    return { key: 'noShow', label: 'لم تحضر', tone: 'danger' };
  if (s.includes('cancel') || s.includes('ملغ')) return { key: 'cancelled', label: 'ملغي', tone: 'danger' };
  if (s.includes('complete') || s.includes('done') || s.includes('finished') || s.includes('مكتمل') || s.includes('منجز'))
    return { key: 'completed', label: 'مكتمل', tone: 'success' };
  if (s.includes('confirm') || s.includes('مؤكد') || s.includes('مثبت'))
    return { key: 'confirmed', label: 'مؤكد', tone: 'info' };
  if (s.includes('book') || s.includes('reserv') || s.includes('محجوز') || s === 'حجز')
    return { key: 'booked', label: 'محجوز', tone: 'info' };
  if (s.includes('pending') || s.includes('wait') || s.includes('unconfirmed') || s.includes('انتظار') || s.includes('معلق') || s.includes('جديد'))
    return { key: 'pending', label: 'قيد الانتظار', tone: 'warning' };
  if (s.includes('resched') || s.includes('معاد')) return { key: 'pending', label: 'إعادة جدولة', tone: 'warning' };
  return { key: 'other', label: trimmed, tone: 'neutral' };
}

function parseDateTime(dateRaw: unknown): Date | null {
  const dateText = asText(dateRaw);
  if (!dateText) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    const d = new Date(`${dateText}T00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(dateText);
  return Number.isNaN(d.getTime()) ? null : d;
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

function mapRow(row: AppointmentRow, index: number, clientsById: Map<string, ClientLookup>): Appointment {
  const idRaw = asText(row.id);
  const clientId = asText(row.client_id);
  const client = clientId ? clientsById.get(clientId) : undefined;

  const dateValue = parseDateTime(row.appointment_date);
  const dateText = dateValue ? dateFormatter.format(dateValue) : asText(row.appointment_date) || '—';
  const timeText = dateValue ? timeFormatter.format(dateValue) : '—';

  const statusRaw = asText(row.status);

  return {
    id: idRaw || `row-${index}`,
    clientId,
    patientName: client?.fullName || '—',
    phone: client?.phone || '',
    dateValue,
    dateText,
    timeText,
    service: asText(row.service),
    statusRaw,
    status: getStatusInfo(statusRaw),
    notes: asText(row.notes),
    raw: row,
  };
}

function translateQueryError(error: { code?: string | null; message?: string | null }): string {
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

async function loadClientLookup(
  supabase: SupabaseClient,
  clientIds: string[],
): Promise<{ map: Map<string, ClientLookup>; error: string | null }> {
  const map = new Map<string, ClientLookup>();
  for (let start = 0; start < clientIds.length; start += CLIENT_ID_BATCH) {
    const batch = clientIds.slice(start, start + CLIENT_ID_BATCH);
    const { data, error } = await supabase
      .from(CLIENTS_TABLE)
      .select('id, full_name, phone')
      .in('id', batch);
    if (error) {
      return { map, error: formatDbError(error as DbErrorLike) };
    }
    for (const row of Array.isArray(data) ? data : []) {
      if (!row || typeof row !== 'object') continue;
      const record = row as Record<string, unknown>;
      const id = asText(record.id);
      if (!id) continue;
      map.set(id, { fullName: asText(record.full_name), phone: asText(record.phone) });
    }
  }
  return { map, error: null };
}

/**
 * Read-only fetch of existing appointments plus the name/phone of each
 * referenced client (clients.id). Only SELECT statements are performed.
 */
export async function fetchAppointments(supabase: SupabaseClient): Promise<AppointmentsResult> {
  try {
    const { data, error } = await supabase.from(TABLE).select('*').limit(MAX_ROWS);
    if (error) {
      return { rows: [], columns: [], error: translateQueryError(error), clientsError: null };
    }

    const rawRows = (Array.isArray(data) ? data : []) as AppointmentRow[];
    const columns = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];

    const clientIds = Array.from(
      new Set(rawRows.map((row) => asText(row.client_id)).filter((id) => id !== '')),
    );
    let clientsById = new Map<string, ClientLookup>();
    let clientsError: string | null = null;
    if (clientIds.length > 0) {
      const lookup = await loadClientLookup(supabase, clientIds);
      clientsById = lookup.map;
      clientsError = lookup.error;
    }

    const rows = rawRows.map((row, index) => mapRow(row, index, clientsById)).sort((a, b) => {
      if (a.dateValue && b.dateValue) return b.dateValue.getTime() - a.dateValue.getTime();
      if (a.dateValue) return -1;
      if (b.dateValue) return 1;
      return a.patientName.localeCompare(b.patientName, 'ar');
    });

    return { rows, columns, error: null, clientsError };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      rows: [],
      columns: [],
      error: `تعذّر الاتصال بقاعدة البيانات: ${message}`,
      clientsError: null,
    };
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
