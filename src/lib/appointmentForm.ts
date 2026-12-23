/**
 * Pure helpers for the "New appointment" form.
 *
 * The columns of `clients` and `appointments` are known and declared here
 * explicitly. Nothing is read from /rest/v1/ (no OpenAPI/schema probing), no
 * secret or service-role key is used anywhere, and no table, column, policy or
 * data definition is created or changed by this module.
 */

export type Relation = { table: string; column: string };

export type ColumnKind =
  | 'text'
  | 'email'
  | 'phone'
  | 'longtext'
  | 'integer'
  | 'number'
  | 'boolean'
  | 'date'
  | 'time'
  | 'datetime'
  | 'uuid'
  | 'relation'
  | 'json'
  | 'unknown';

export type AppointmentColumn = {
  name: string;
  pgType: string;
  kind: ColumnKind;
  isPrimaryKey: boolean;
  /** Foreign-key target, when this column references another table. */
  relation: Relation | null;
  /** True when the database fills the column on insert (default/identity). */
  hasDefault: boolean;
  /** Raw default expression, e.g. "now()" or "'booked'::text". */
  defaultValue: string | null;
  /** Literal default usable as a form prefill, e.g. "booked". */
  defaultLiteral: string | null;
  isArray: boolean;
  required: boolean;
  nullable: boolean | null;
  enumValues: string[];
  description: string;
};

export type AppointmentSchema = {
  table: string;
  columns: AppointmentColumn[];
  source: 'known';
  sourceNote: string;
  warnings: string[];
};

export type FormField = AppointmentColumn;
export type FieldErrors = Record<string, string>;
export type PayloadResult = { payload: Record<string, unknown>; errors: FieldErrors };

type ColumnSpec = Partial<
  Pick<
    AppointmentColumn,
    | 'isPrimaryKey'
    | 'relation'
    | 'hasDefault'
    | 'defaultValue'
    | 'defaultLiteral'
    | 'isArray'
    | 'required'
    | 'nullable'
    | 'enumValues'
    | 'description'
  >
>;

function column(name: string, pgType: string, kind: ColumnKind, spec: ColumnSpec = {}): AppointmentColumn {
  return {
    name,
    pgType,
    kind,
    isPrimaryKey: false,
    relation: null,
    hasDefault: false,
    defaultValue: null,
    defaultLiteral: null,
    isArray: false,
    required: false,
    nullable: null,
    enumValues: [],
    description: '',
    ...spec,
  };
}

export const CLIENTS_TABLE = 'clients';
export const APPOINTMENTS_TABLE = 'appointments';

/** Known columns of the existing `clients` table. */
export const CLIENTS_SCHEMA: AppointmentSchema = {
  table: CLIENTS_TABLE,
  source: 'known',
  sourceNote: 'الأعمدة المعروفة لجدول clients',
  warnings: [],
  columns: [
    column('id', 'uuid', 'uuid', { isPrimaryKey: true, hasDefault: true, defaultValue: 'gen_random_uuid()' }),
    column('user_id', 'uuid', 'uuid', { hasDefault: true, defaultValue: 'auth.uid()' }),
    column('full_name', 'text', 'text', { required: true }),
    column('phone', 'text', 'text'),
    column('age', 'integer', 'integer'),
    column('skin_type', 'text', 'text'),
    column('fitzpatrick', 'text', 'text'),
    column('skin_concerns', 'text', 'text'),
    column('hair_concerns', 'text', 'text'),
    column('medical_history', 'text', 'text'),
    column('allergies', 'text', 'text'),
    column('medications', 'text', 'text'),
    column('notes', 'text', 'text'),
    column('created_at', 'timestamptz', 'datetime', { hasDefault: true, defaultValue: 'now()' }),
  ],
};

/** Known columns of the existing `appointments` table. */
export const APPOINTMENTS_SCHEMA: AppointmentSchema = {
  table: APPOINTMENTS_TABLE,
  source: 'known',
  sourceNote: 'الأعمدة المعروفة لجدول appointments',
  warnings: [],
  columns: [
    column('id', 'uuid', 'uuid', { isPrimaryKey: true, hasDefault: true, defaultValue: 'gen_random_uuid()' }),
    column('user_id', 'uuid', 'uuid', { hasDefault: true, defaultValue: 'auth.uid()' }),
    column('client_id', 'uuid', 'uuid', { required: true, relation: { table: CLIENTS_TABLE, column: 'id' } }),
    column('appointment_date', 'timestamptz', 'datetime', { required: true }),
    column('service', 'text', 'text'),
    column('status', 'text', 'text', {
      hasDefault: true,
      defaultValue: "'booked'::text",
      defaultLiteral: 'booked',
      enumValues: ['booked', 'confirmed', 'completed', 'cancelled', 'no_show'],
    }),
    column('notes', 'text', 'text'),
    column('created_at', 'timestamptz', 'datetime', { hasDefault: true, defaultValue: 'now()' }),
  ],
};

function normalizeName(name: string): string {
  return name.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

/**
 * Columns the database generates itself. They are never part of the form and
 * must never be sent in an insert payload.
 */
const GENERATED_COLUMN_NAMES = new Set(['id', 'userid', 'createdat']);

/** System-managed columns that never appear as editable form fields. */
const META_COLUMN_NAMES = new Set(['id', 'userid', 'createdat', 'updatedat']);

export function isAutoColumn(col: AppointmentColumn): boolean {
  const normalized = normalizeName(col.name);
  if (META_COLUMN_NAMES.has(normalized)) return true;
  if (col.isPrimaryKey) return true;
  if (col.hasDefault) {
    const defaultText = (col.defaultValue ?? '').toLowerCase();
    if (
      normalized.endsWith('at') ||
      normalized.endsWith('by') ||
      normalized === 'created' ||
      defaultText.includes('auth.uid') ||
      defaultText.includes('now()') ||
      defaultText.includes('gen_random')
    ) {
      return true;
    }
  }
  return false;
}

export type FormFieldsResult = { fields: FormField[]; autoColumns: AppointmentColumn[] };

export function buildFormFields(schema: AppointmentSchema | AppointmentColumn[]): FormFieldsResult {
  const list = Array.isArray(schema) ? schema : schema.columns;
  const autoColumns: AppointmentColumn[] = [];
  const fields: FormField[] = [];
  for (const col of list) {
    if (isAutoColumn(col)) autoColumns.push(col);
    else fields.push(col);
  }
  return { fields, autoColumns };
}

export function initialValues(fields: FormField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    values[field.name] = field.defaultLiteral != null ? String(field.defaultLiteral) : '';
  }
  return values;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INT_PATTERN = /^[+-]?\d+$/;
const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
// Local datetime value from <input type="datetime-local"> (no timezone suffix).
const LOCAL_DATETIME_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

function isValidTimeParts(hoursRaw: string, minutesRaw: string, secondsRaw?: string): boolean {
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  const seconds = secondsRaw ? Number(secondsRaw) : 0;
  return (
    Number.isInteger(hours) &&
    hours >= 0 &&
    hours <= 23 &&
    Number.isInteger(minutes) &&
    minutes >= 0 &&
    minutes <= 59 &&
    Number.isInteger(seconds) &&
    seconds >= 0 &&
    seconds <= 59
  );
}

function isValidCalendarDate(text: string): boolean {
  const match = text.match(DATE_PATTERN);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

type ScalarResult = { value?: unknown; error?: string };

function convertScalar(kind: ColumnKind, raw: string): ScalarResult {
  const text = raw.trim();
  switch (kind) {
    case 'text':
    case 'email':
    case 'phone':
    case 'longtext':
    case 'unknown':
      return { value: text };
    case 'uuid':
      return UUID_PATTERN.test(text) ? { value: text } : { error: 'صيغة المعرّف (UUID) غير صالحة' };
    case 'integer': {
      if (!INT_PATTERN.test(text)) return { error: 'أدخل عددًا صحيحًا' };
      const value = Number(text);
      if (!Number.isSafeInteger(value)) return { error: 'العدد خارج النطاق المسموح' };
      return { value };
    }
    case 'number': {
      if (!NUMBER_PATTERN.test(text)) return { error: 'أدخل رقمًا صحيحًا' };
      const value = Number(text);
      if (!Number.isFinite(value)) return { error: 'الرقم خارج النطاق المسموح' };
      return { value };
    }
    case 'boolean': {
      const lowered = text.toLowerCase();
      if (['true', '1', 'yes', 'نعم'].includes(lowered)) return { value: true };
      if (['false', '0', 'no', 'لا'].includes(lowered)) return { value: false };
      return { error: 'القيمة يجب أن تكون نعم أو لا' };
    }
    case 'date':
      return isValidCalendarDate(text) ? { value: text } : { error: 'صيغة التاريخ غير صالحة' };
    case 'time': {
      const match = text.match(TIME_PATTERN);
      if (!match || !isValidTimeParts(match[1], match[2], match[3])) {
        return { error: 'صيغة الوقت غير صالحة' };
      }
      return { value: text };
    }
    case 'datetime': {
      const local = text.match(LOCAL_DATETIME_PATTERN);
      if (local) {
        if (!isValidCalendarDate(local[1])) return { error: 'صيغة التاريخ غير صالحة' };
        if (!isValidTimeParts(local[2], local[3], local[4])) return { error: 'صيغة الوقت غير صالحة' };
        const hours = local[2].padStart(2, '0');
        const seconds = local[4] ? `:${local[4]}` : '';
        const parsedLocal = new Date(`${local[1]}T${hours}:${local[3]}${seconds}`);
        if (Number.isNaN(parsedLocal.getTime())) {
          return { error: 'صيغة التاريخ والوقت غير صالحة' };
        }
        return { value: parsedLocal.toISOString() };
      }
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) return { error: 'صيغة التاريخ والوقت غير صالحة' };
      return { value: parsed.toISOString() };
    }
    case 'relation':
      return text ? { value: text } : { error: 'القيمة المختارة غير صالحة' };
    case 'json':
      try {
        return { value: JSON.parse(text) };
      } catch {
        return { error: 'صيغة JSON غير صالحة' };
      }
    default:
      return { value: text };
  }
}

/**
 * Builds a typed insert payload from form values:
 *  - empty values are omitted (database defaults apply),
 *  - required empty values produce an error,
 *  - scalar types are validated and coerced,
 *  - server-generated columns (id, user_id, created_at) are never included.
 */
export function buildInsertPayload(fields: FormField[], values: Record<string, string>): PayloadResult {
  const payload: Record<string, unknown> = {};
  const errors: FieldErrors = {};

  for (const col of fields) {
    const normalized = normalizeName(col.name);
    if (GENERATED_COLUMN_NAMES.has(normalized)) continue;

    const raw = values[col.name] ?? '';
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text === '') {
      if (col.required) errors[col.name] = 'هذا الحقل مطلوب';
      continue;
    }

    if (col.kind === 'relation') {
      errors[col.name] = 'القيمة المختارة غير صالحة';
      continue;
    }
    if (col.enumValues.length > 0 && !col.enumValues.includes(text)) {
      errors[col.name] = 'القيمة المختارة غير صالحة';
      continue;
    }

    const converted = convertScalar(col.kind, text);
    if (converted.error) {
      errors[col.name] = converted.error;
      continue;
    }
    payload[col.name] = col.isArray
      ? Array.isArray(converted.value)
        ? converted.value
        : [converted.value]
      : converted.value;
  }

  return { payload, errors };
}

export type AppointmentInput = {
  clientId: string;
  appointmentDate: string;
  service?: string;
  status?: string;
  notes?: string;
};

/** Payload for `appointments` — only client_id, appointment_date, service, status, notes. */
export function buildAppointmentPayload(input: AppointmentInput): PayloadResult {
  const { fields } = buildFormFields(APPOINTMENTS_SCHEMA);
  return buildInsertPayload(fields, {
    client_id: input.clientId ?? '',
    appointment_date: input.appointmentDate ?? '',
    service: input.service ?? '',
    status: input.status ?? '',
    notes: input.notes ?? '',
  });
}

export type ClientInput = { fullName: string; phone?: string };

/** Payload for `clients` — only full_name (required) and phone (optional). */
export function buildClientPayload(input: ClientInput): PayloadResult {
  const { fields } = buildFormFields(CLIENTS_SCHEMA);
  return buildInsertPayload(fields, {
    full_name: input.fullName ?? '',
    phone: input.phone ?? '',
  });
}

export type DbErrorLike = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

/** Exact provider error text, untouched apart from field labels. */
export function formatDbError(error: DbErrorLike): string {
  const lines: string[] = [];
  if (typeof error.code === 'string' && error.code.trim() !== '') lines.push(`code: ${error.code}`);
  if (typeof error.message === 'string' && error.message.trim() !== '') lines.push(`message: ${error.message}`);
  if (typeof error.details === 'string' && error.details.trim() !== '') lines.push(`details: ${error.details}`);
  if (typeof error.hint === 'string' && error.hint.trim() !== '') lines.push(`hint: ${error.hint}`);
  return lines.length > 0 ? lines.join('\n') : 'unknown database error';
}

export function isPermissionError(error: DbErrorLike): boolean {
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`;
  return error.code === '42501' || /permission denied|row-level security|violates row-level/i.test(text);
}
