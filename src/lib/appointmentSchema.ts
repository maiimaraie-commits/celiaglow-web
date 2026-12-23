/**
 * Runtime access to the existing `appointments` table:
 *  - reads the table description/relations with the signed-in staff session,
 *  - reads related (foreign key) rows for select options,
 *  - inserts one appointment and returns the exact provider error on failure.
 *
 * No table, column, policy or data definition is ever created or changed here.
 */
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { loadConfig } from './config';
import {
  buildRowBasedSchema,
  formatDbError,
  isPermissionError,
  parseOpenApiSchema,
  type AppointmentSchema,
  type DbErrorLike,
  type Relation,
} from './appointmentForm';

export const TABLE = 'appointments';

export type SchemaLoadResult = {
  schema: AppointmentSchema | null;
  /** Exact error text when the table description could not be read at all. */
  error: string | null;
  warnings: string[];
};

async function tryOpenApiSchema(
  accessToken: string,
  warnings: string[]
): Promise<AppointmentSchema | null> {
  try {
    const config = await loadConfig();
    if (!config.configured) return null;
    const base = config.supabaseUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/rest/v1/`, {
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/openapi+json, application/json',
      },
      cache: 'no-store',
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      warnings.push(`GET /rest/v1/ (OpenAPI) → HTTP ${response.status}: ${body.slice(0, 300)}`);
      return null;
    }
    const spec: unknown = await response.json().catch(() => null);
    const schema = parseOpenApiSchema(spec, TABLE);
    if (!schema) warnings.push('استجابة OpenAPI لا تحتوي تعريف جدول appointments.');
    return schema;
  } catch (err) {
    warnings.push(`GET /rest/v1/ (OpenAPI) → ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Reads the real columns and foreign-key relations of `appointments`:
 * 1. PostgREST OpenAPI description with the staff JWT (full types, defaults, FKs);
 * 2. fallback: keys of an existing row via SELECT (read-only).
 */
export async function loadAppointmentSchema(
  supabase: SupabaseClient,
  session: Session | null
): Promise<SchemaLoadResult> {
  const warnings: string[] = [];

  if (session?.access_token) {
    const schema = await tryOpenApiSchema(session.access_token, warnings);
    if (schema) return { schema, error: null, warnings: schema.warnings.concat(warnings) };
  } else {
    warnings.push('لا توجد جلسة دخول نشطة؛ تعذّرت قراءة مواصفات الجدول من REST.');
  }

  try {
    const { data, error } = await supabase.from(TABLE).select('*').limit(1);
    if (error) {
      return { schema: null, error: formatDbError(error as DbErrorLike), warnings };
    }
    const firstRow =
      Array.isArray(data) && data.length > 0 && typeof data[0] === 'object' && data[0] !== null
        ? (data[0] as Record<string, unknown>)
        : null;
    const schema = buildRowBasedSchema(firstRow ? Object.keys(firstRow) : [], TABLE);
    schema.warnings = warnings.concat(schema.warnings);
    return { schema, error: null, warnings: schema.warnings };
  } catch (err) {
    const raw: DbErrorLike = { message: err instanceof Error ? err.message : String(err) };
    return { schema: null, error: formatDbError(raw), warnings };
  }
}

export type RelationOption = { value: string; label: string };
export type RelationOptionsResult = { options: RelationOption[]; error: string | null };

const LABEL_COLUMNS = [
  'name',
  'full_name',
  'fullname',
  'patient_name',
  'patientname',
  'service_name',
  'servicename',
  'title',
  'label',
  'display_name',
  'اسم',
  'الاسم',
];
const IGNORED_LABEL_COLUMNS = /note|desc|created|updated|deleted|modified/i;

function pickLabel(row: Record<string, unknown>, valueColumn: string, value: string): string {
  const keys = Object.keys(row);
  const normalized = new Map<string, string>();
  for (const key of keys) {
    normalized.set(key.toLowerCase().replace(/[\s_\-.]+/g, ''), key);
  }
  for (const candidate of LABEL_COLUMNS) {
    const key = normalized.get(candidate.replace(/[\s_\-.]+/g, ''));
    if (!key || key === valueColumn) continue;
    const cell = row[key];
    if (typeof cell === 'string' && cell.trim() !== '') return cell.trim();
  }
  for (const key of keys) {
    if (key === valueColumn || IGNORED_LABEL_COLUMNS.test(key)) continue;
    const cell = row[key];
    if (typeof cell === 'string' && cell.trim() !== '' && cell.length <= 80) return cell.trim();
  }
  return value;
}

/** Read-only fetch of related rows to populate a foreign key dropdown. */
export async function loadRelationOptions(
  supabase: SupabaseClient,
  relation: Relation
): Promise<RelationOptionsResult> {
  try {
    const { data, error } = await supabase.from(relation.table).select('*').limit(200);
    if (error) return { options: [], error: formatDbError(error as DbErrorLike) };
    const rows = (Array.isArray(data) ? data : []).filter(
      (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
    );
    const options: RelationOption[] = [];
    for (const row of rows) {
      const raw = row[relation.column];
      const value = raw === null || raw === undefined ? '' : String(raw);
      if (value === '') continue;
      const label = pickLabel(row, relation.column, value);
      options.push({ value, label: label === value ? value : `${value} — ${label}` });
    }
    return { options, error: null };
  } catch (err) {
    return { options: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export type InsertOutcome =
  | { ok: true }
  | { ok: false; raw: DbErrorLike; text: string; permission: boolean };

/**
 * Inserts a single row into the existing `appointments` table.
 * No .select() is chained so the response needs INSERT privilege only and the
 * provider error (if any) is surfaced verbatim to the user.
 */
export async function insertAppointment(
  supabase: SupabaseClient,
  payload: Record<string, unknown>
): Promise<InsertOutcome> {
  try {
    const { error } = await supabase.from(TABLE).insert(payload);
    if (!error) return { ok: true };
    const raw: DbErrorLike = {
      code: error.code ?? null,
      message: error.message ?? null,
      details: (error as { details?: string | null }).details ?? null,
      hint: (error as { hint?: string | null }).hint ?? null,
    };
    return { ok: false, raw, text: formatDbError(raw), permission: isPermissionError(raw) };
  } catch (err) {
    const raw: DbErrorLike = { message: err instanceof Error ? err.message : String(err) };
    return { ok: false, raw, text: formatDbError(raw), permission: false };
  }
}
