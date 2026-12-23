/**
 * Pure helpers for the "New appointment" form.
 *
 * Everything here is derived from the real PostgREST OpenAPI description of
 * the existing `appointments` table (or, as a fallback, from the keys of an
 * existing row). Nothing in this module invents column names, and nothing
 * creates, alters or deletes tables/policies.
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
  /** Exact column name as defined in the existing database table. */
  name: string;
  /** PostgREST / Postgres type hint for the column. */
  pgType: string;
  kind: ColumnKind;
  isPrimaryKey: boolean;
  /** Foreign key declared on the existing table, when PostgREST reports one. */
  relation: Relation | null;
  hasDefault: boolean;
  /** Raw default expression reported by the database (may be SQL such as now()). */
  defaultValue: string | null;
  /** Concrete literal value parsed from the default (e.g. `pending`), else null. */
  defaultLiteral: string | null;
  isArray: boolean;
  /** True only when the database description explicitly says NOT NULL without a default. */
  required: boolean;
  nullable: boolean | null;
  enumValues: string[];
  description: string;
};

export type AppointmentSchema = {
  table: string;
  columns: AppointmentColumn[];
  /** Where the column list came from. */
  source: 'openapi' | 'rows';
  sourceNote: string;
  warnings: string[];
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PK_TAG = /<pk\s*\/>|primary key/i;
const FK_TAG = /<fk\s+table=(['"])([^'"]+)\1\s+column=(['"])([^'"]+)\3\s*\/?>/i;

/** Reads a Postgres literal default such as 'pending'::text, true or 12; returns null for expressions. */
export function parseDefaultLiteral(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const stringCast = /^'((?:[^']|'')*)'(?:::[\w\s.[\]"]+)?$/.exec(value);
  if (stringCast) return stringCast[1].replace(/''/g, "'");
  if (/^(true|false)$/i.test(value)) return value.toLowerCase();
  if (/^[-+]?\d+(\.\d+)?$/.test(value)) return value;
  return null;
}

function scalarType(prop: JsonRecord): { type: string; isArray: boolean } {
  let raw = prop.type;
  if (Array.isArray(raw)) {
    raw = raw.find((item): item is string => typeof item === 'string' && item !== 'null') ?? '';
  }
  const type = typeof raw === 'string' ? raw : '';
  if (type === 'array') {
    const items = isRecord(prop.items) ? prop.items : {};
    let inner = items.type;
    if (Array.isArray(inner)) {
      inner = inner.find((item): item is string => typeof item === 'string' && item !== 'null') ?? '';
    }
    return { type: typeof inner === 'string' ? inner : '', isArray: true };
  }
  return { type, isArray: false };
}

const INTEGER_TYPES = ['int', 'int2', 'int4', 'int8', 'smallint', 'integer', 'bigint', 'serial', 'smallserial', 'bigserial'];
const NUMBER_TYPES = ['numeric', 'decimal', 'float4', 'float8', 'real', 'double precision', 'money'];

export function inferColumnKind(
  name: string,
  pgType: string,
  openApiType: string,
  _relation: Relation | null
): ColumnKind {
  // Foreign keys keep their real scalar type (the FK target lives in `column.relation`)
  // so values are still validated/converted before an insert is attempted.
  const t = (pgType || '').toLowerCase();
  const bt = (openApiType || '').toLowerCase();
  const n = name.toLowerCase();

  if (bt === 'boolean' || t === 'bool' || t === 'boolean') return 'boolean';
  if (bt === 'integer' || INTEGER_TYPES.includes(t)) return 'integer';
  if (bt === 'number' || NUMBER_TYPES.includes(t)) return 'number';
  if (t === 'date' || bt === 'date') return 'date';
  if (t === 'time' || t === 'timetz' || t.startsWith('time ')) return 'time';
  if (t.startsWith('timestamp') || t === 'datetime' || bt === 'datetime') return 'datetime';
  if (t === 'uuid') return 'uuid';
  if (t === 'json' || t === 'jsonb' || bt === 'object') return 'json';
  if (/e[-_]?mail|بريد/.test(n)) return 'email';
  if (/phone|mobile|whatsapp|telephone|contact|هاتف|جوال/.test(n)) return 'phone';
  if (/note|desc|comment|remarks|address|reason|ملاحظات|عنوان/.test(n)) return 'longtext';
  if (/date|day|تاريخ/.test(n) && bt === '') return 'date';
  if (/time|وقت/.test(n) && bt === '') return 'time';
  return bt === 'string' || t === '' || t === 'text' || t === 'varchar' || t === 'bpchar' ? 'text' : 'unknown';
}

function pickSchemaNode(spec: unknown, table: string): JsonRecord | null {
  if (!isRecord(spec)) return null;
  const containers: unknown[] = [];
  if (isRecord(spec.components) && isRecord(spec.components.schemas)) containers.push(spec.components.schemas);
  if (isRecord(spec.definitions)) containers.push(spec.definitions);
  for (const container of containers) {
    if (!isRecord(container)) continue;
    for (const key of [table, `public.${table}`, `public/${table}`]) {
      const node = container[key];
      if (isRecord(node) && isRecord(node.properties)) return node;
    }
  }
  return null;
}

/**
 * Parses the PostgREST OpenAPI description (OpenAPI 3 `components.schemas` or
 * Swagger 2 `definitions`) for the given existing table.
 */
export function parseOpenApiSchema(spec: unknown, table = 'appointments'): AppointmentSchema | null {
  const node = pickSchemaNode(spec, table);
  if (!node) return null;
  const props = node.properties as JsonRecord;
  const requiredList = Array.isArray(node.required)
    ? node.required.filter((item): item is string => typeof item === 'string')
    : [];

  const columns: AppointmentColumn[] = [];
  for (const [name, rawProp] of Object.entries(props)) {
    if (!isRecord(rawProp)) continue;
    const prop = rawProp;
    const description = typeof prop.description === 'string' ? prop.description : '';
    const fkMatch = FK_TAG.exec(description);
    const relation = fkMatch ? { table: fkMatch[2], column: fkMatch[4] } : null;
    const isPrimaryKey = PK_TAG.test(description);
    const { type: openApiType, isArray } = scalarType(prop);
    const format = typeof prop.format === 'string' ? prop.format : '';
    const pgType = format && !format.startsWith('enum_') ? format : openApiType;
    const kind = inferColumnKind(name, pgType, openApiType, relation);

    const rawDefault = prop.default;
    const hasDefault = rawDefault !== undefined && rawDefault !== null;
    const defaultValue = hasDefault
      ? typeof rawDefault === 'string'
        ? rawDefault
        : JSON.stringify(rawDefault)
      : null;
    const defaultLiteral = hasDefault && !isArray ? parseDefaultLiteral(defaultValue) : null;

    const enumValues = Array.isArray(prop.enum)
      ? prop.enum.filter((item): item is string => typeof item === 'string' || typeof item === 'number')
          .map((item) => String(item))
      : [];
    const nullable = typeof prop.nullable === 'boolean' ? prop.nullable : null;
    const required = !hasDefault && (requiredList.includes(name) || nullable === false);

    columns.push({
      name,
      pgType,
      kind,
      isPrimaryKey,
      relation,
      hasDefault,
      defaultValue,
      defaultLiteral,
      isArray,
      required,
      nullable,
      enumValues,
      description,
    });
  }

  if (columns.length === 0) return null;
  return {
    table,
    columns,
    source: 'openapi',
    sourceNote: `الأعمدة والعلاقات مقروءة مباشرة من تعريف REST لجدول ${table} (${columns.length} عمودًا).`,
    warnings: [],
  };
}

/** Builds a schema from the keys of an existing row (used when OpenAPI is not reachable). */
export function buildRowBasedSchema(columnNames: string[], table = 'appointments'): AppointmentSchema {
  const columns: AppointmentColumn[] = columnNames.map((name) => {
    const lower = name.toLowerCase();
    const isPrimaryKey = lower === 'id' || /(^id$|[a-z]id$)/.test(lower);
    const kind = inferColumnKind(name, '', '', null);
    return {
      name,
      pgType: '',
      kind,
      isPrimaryKey,
      relation: null,
      hasDefault: isPrimaryKey,
      defaultValue: null,
      defaultLiteral: null,
      isArray: false,
      required: false,
      nullable: null,
      enumValues: [],
      description: '',
    };
  });

  return {
    table,
    columns,
    source: 'rows',
    sourceNote:
      columnNames.length > 0
        ? `أسماء الأعمدة مقروءة من صفوف جدول ${table} الفعلية (${columnNames.length} عمودًا).`
        : `لم تُقرأ أي أعمدة من جدول ${table}.`,
    warnings:
      columnNames.length > 0
        ? ['مواصفات الأعمدة الكاملة (الأنواع والعلاقات) لم تكن متاحة، لذلك الحقول مبنية على أسماء الأعمدة الموجودة في الصفوف فقط.']
        : [],
  };
}

const AUTO_META_COLUMNS = new Set([
  'createdat',
  'createdon',
  'createdby',
  'updatedat',
  'updatedon',
  'updatedby',
  'insertedat',
  'insertedon',
  'deletedat',
  'deletedon',
  'modifiedat',
  'modifiedby',
]);

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[\s_\-.]+/g, '');
}

/** Columns the database fills itself; they are never shown as form inputs. */
export function isAutoColumn(column: AppointmentColumn): boolean {
  if (AUTO_META_COLUMNS.has(normalizeName(column.name))) return true;
  if (column.isPrimaryKey && (column.hasDefault || column.kind === 'integer')) return true;
  return false;
}

export type FormFields = { fields: AppointmentColumn[]; autoColumns: AppointmentColumn[] };

export function buildFormFields(schema: AppointmentSchema): FormFields {
  const fields: AppointmentColumn[] = [];
  const autoColumns: AppointmentColumn[] = [];
  for (const column of schema.columns) {
    if (isAutoColumn(column)) autoColumns.push(column);
    else fields.push(column);
  }
  return { fields, autoColumns };
}

export type FieldValue = string;

export function initialValues(fields: AppointmentColumn[]): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const field of fields) values[field.name] = field.defaultLiteral ?? '';
  return values;
}

type Converted = { value?: unknown; error?: string };

const INT_PATTERN = /^[-+]?\d+$/;
const NUM_PATTERN = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

function convertScalar(column: AppointmentColumn, raw: string): Converted {
  const text = raw.trim();
  switch (column.kind) {
    case 'boolean':
      if (text === 'true') return { value: true };
      if (text === 'false') return { value: false };
      return { error: 'اختر «نعم» أو «لا»' };
    case 'integer': {
      if (!INT_PATTERN.test(text)) return { error: 'يجب إدخال عدد صحيح' };
      const num = Number(text);
      return Number.isSafeInteger(num) ? { value: num } : { value: text };
    }
    case 'number': {
      if (!NUM_PATTERN.test(text)) return { error: 'يجب إدخال رقم صالح' };
      const num = Number(text);
      return Number.isFinite(num) ? { value: num } : { error: 'يجب إدخال رقم صالح' };
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(text)
        ? { value: text }
        : { error: 'صيغة التاريخ يجب أن تكون YYYY-MM-DD' };
    case 'time': {
      const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
      const hours = match ? Number(match[1]) : NaN;
      const minutes = match ? Number(match[2]) : NaN;
      const seconds = match && match[3] !== undefined ? Number(match[3]) : 0;
      const valid =
        match !== null &&
        hours >= 0 &&
        hours <= 23 &&
        minutes >= 0 &&
        minutes <= 59 &&
        seconds >= 0 &&
        seconds <= 59;
      return valid ? { value: text } : { error: 'صيغة الوقت يجب أن تكون HH:MM' };
    }
    case 'datetime': {
      const date = new Date(text);
      return Number.isNaN(date.getTime())
        ? { error: 'صيغة التاريخ والوقت غير صالحة' }
        : { value: date.toISOString() };
    }
    case 'json':
      try {
        return { value: JSON.parse(text) };
      } catch {
        return { error: 'نص JSON غير صالح' };
      }
    case 'longtext':
      return { value: raw.trim() };
    default:
      return { value: text };
  }
}

function convertArray(column: AppointmentColumn, raw: string): Converted {
  const parts = raw.split(',').map((part) => part.trim()).filter((part) => part !== '');
  const items: unknown[] = [];
  for (const part of parts) {
    const parsed = convertScalar(column, part);
    if (parsed.error) return { error: parsed.error };
    items.push(parsed.value);
  }
  return { value: items };
}

export type PayloadResult = { payload: Record<string, unknown>; errors: Record<string, string> };

/** Builds the insert payload using only real column names from the schema. */
export function buildInsertPayload(
  fields: AppointmentColumn[],
  values: Record<string, string>
): PayloadResult {
  const payload: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const column of fields) {
    const raw = values[column.name] ?? '';
    if (raw.trim() === '') {
      if (column.required && !column.hasDefault) errors[column.name] = 'هذا الحقل مطلوب';
      continue;
    }
    const parsed = column.isArray ? convertArray(column, raw) : convertScalar(column, raw);
    if (parsed.error) {
      errors[column.name] = parsed.error;
      continue;
    }
    if (parsed.value !== undefined) payload[column.name] = parsed.value;
  }

  return { payload, errors };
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
