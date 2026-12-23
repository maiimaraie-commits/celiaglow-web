import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadConfig } from './config';

let client: SupabaseClient | null = null;
let pending: Promise<SupabaseClient | null> | null = null;

/**
 * Returns a Supabase client authenticated with the public anon key, or null
 * when the project connection is not configured yet. Only Supabase Auth and
 * read-only SELECT queries are used by this application.
 */
export function getSupabase(): Promise<SupabaseClient | null> {
  if (client) return Promise.resolve(client);
  if (!pending) {
    pending = loadConfig().then((config) => {
      if (!config.configured) return null;
      client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          flowType: 'pkce',
        },
      });
      return client;
    });
  }
  return pending;
}
