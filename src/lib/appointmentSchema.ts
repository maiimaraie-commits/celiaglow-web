/**
 * Runtime access to the existing `appointments` and `clients` tables:
 *  - reads clients (id, full_name, phone) with the signed-in staff session,
 *  - inserts one client and/or one appointment,
 *  - returns the exact provider error on failure.
 *
 * The columns are known and declared in appointmentForm.ts. Nothing is read
 * from /rest/v1/ OpenAPI, no secret/service-role key is used, and no table,
 * column, policy or data definition is ever created or changed here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLIENTS_TABLE, APPOINTMENTS_TABLE, formatDbError, isPermissionError, type DbErrorLike } from './appointmentForm';

export const TABLE = APPOINTMENTS_TABLE;
export const CLIENTS = CLIENTS_TABLE;

const CLIENT_LIST_LIMIT = 1000;

export type ClientOption = { id: string; fullName: string; phone: string };

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

function toDbError(error: unknown): DbErrorLike {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    return {
      code: typeof record.code === 'string' ? record.code : null,
      message: typeof record.message === 'string' ? record.message : null,
      details: typeof record.details === 'string' ? record.details : null,
      hint: typeof record.hint === 'string' ? record.hint : null,
    };
  }
  return { message: error instanceof Error ? error.message : String(error) };
}

export type ClientsLoadResult = { clients: ClientOption[]; error: string | null };

/** Reads existing clients for the picker (SELECT only, staff session). */
export async function loadClients(supabase: SupabaseClient): Promise<ClientsLoadResult> {
  try {
    const { data, error } = await supabase
      .from(CLIENTS_TABLE)
      .select('id, full_name, phone')
      .order('full_name', { ascending: true })
      .limit(CLIENT_LIST_LIMIT);
    if (error) return { clients: [], error: formatDbError(toDbError(error)) };

    const clients: ClientOption[] = [];
    for (const row of Array.isArray(data) ? data : []) {
      if (!row || typeof row !== 'object') continue;
      const record = row as Record<string, unknown>;
      const id = text(record.id);
      if (!id) continue;
      clients.push({ id, fullName: text(record.full_name), phone: text(record.phone) });
    }
    return { clients, error: null };
  } catch (err) {
    return { clients: [], error: formatDbError(toDbError(err)) };
  }
}

export type InsertOutcome =
  | { ok: true }
  | { ok: false; raw: DbErrorLike; text: string; permission: boolean };

export type InsertClientOutcome =
  | { ok: true; id: string }
  | { ok: false; raw: DbErrorLike; text: string; permission: boolean };

/** Inserts one appointment row with the exact payload built by buildAppointmentPayload. */
export async function insertAppointment(
  supabase: SupabaseClient,
  payload: Record<string, unknown>,
): Promise<InsertOutcome> {
  try {
    const { error } = await supabase.from(TABLE).insert(payload);
    if (error) {
      const raw = toDbError(error);
      return { ok: false, raw, text: formatDbError(raw), permission: isPermissionError(raw) };
    }
    return { ok: true };
  } catch (err) {
    const raw = toDbError(err);
    return { ok: false, raw, text: formatDbError(raw), permission: isPermissionError(raw) };
  }
}

/** Inserts one client row (full_name + optional phone) and returns its generated id. */
export async function insertClient(
  supabase: SupabaseClient,
  payload: Record<string, unknown>,
): Promise<InsertClientOutcome> {
  try {
    const { data, error } = await supabase.from(CLIENTS_TABLE).insert(payload).select('id').single();
    if (error) {
      const raw = toDbError(error);
      return { ok: false, raw, text: formatDbError(raw), permission: isPermissionError(raw) };
    }
    const id = data && typeof data === 'object' ? text((data as Record<string, unknown>).id) : '';
    if (!id) {
      const raw: DbErrorLike = { message: 'تمت الإضافة لكن الاستجابة لم تتضمن معرّف العميلة (id).' };
      return { ok: false, raw, text: formatDbError(raw), permission: false };
    }
    return { ok: true, id };
  } catch (err) {
    const raw = toDbError(err);
    return { ok: false, raw, text: formatDbError(raw), permission: isPermissionError(raw) };
  }
}
