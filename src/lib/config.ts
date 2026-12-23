export type AppConfig = {
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  diagnostics?: {
    urlPresent: boolean;
    keyPresent: boolean;
    urlLooksValid: boolean;
  };
};

const FALLBACK: AppConfig = {
  configured: false,
  supabaseUrl: '',
  supabaseAnonKey: '',
};

let cached: Promise<AppConfig> | null = null;

/**
 * Loads the runtime configuration from the server (`/api/config`).
 * The server reads SUPABASE_URL and SUPABASE_ANON_KEY from the environment,
 * so no secrets are compiled into the client bundle.
 */
export function loadConfig(): Promise<AppConfig> {
  if (!cached) {
    cached = fetch('/api/config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return FALLBACK;
        const data = (await res.json()) as Partial<AppConfig>;
        return {
          configured: Boolean(data.configured),
          supabaseUrl: typeof data.supabaseUrl === 'string' ? data.supabaseUrl : '',
          supabaseAnonKey: typeof data.supabaseAnonKey === 'string' ? data.supabaseAnonKey : '',
          diagnostics: data.diagnostics,
        };
      })
      .catch(() => FALLBACK);
  }
  return cached;
}
