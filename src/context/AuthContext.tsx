import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../lib/supabase';

export type AuthStatus = 'loading' | 'unconfigured' | 'signedOut' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  supabase: SupabaseClient | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'بيانات الدخول غير صحيحة. تحقّق من البريد الإلكتروني وكلمة المرور.';
  if (lower.includes('email not confirmed')) return 'البريد الإلكتروني غير مؤكَّد بعد. راجع بريدك أو تواصل مع مسؤول النظام.';
  if (lower.includes('rate limit') || lower.includes('too many')) return 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.';
  if (lower.includes('network') || lower.includes('failed to fetch')) return 'تعذّر الاتصال بالخدمة. تحقّق من اتصال الإنترنت ثم أعد المحاولة.';
  return `تعذّر تسجيل الدخول: ${message}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    getSupabase()
      .then(async (sb) => {
        if (cancelled) return;
        if (!sb) {
          setStatus('unconfigured');
          return;
        }
        setSupabase(sb);

        const { data } = await sb.auth.getSession();
        if (cancelled) return;
        if (data.session) {
          setSession(data.session);
          setStatus('signedIn');
        } else {
          setStatus('signedOut');
        }

        const listener = sb.auth.onAuthStateChange((_event, nextSession) => {
          setSession(nextSession);
          setStatus(nextSession ? 'signedIn' : 'signedOut');
        });
        unsubscribe = () => listener.data.subscription.unsubscribe();
      })
      .catch(() => {
        if (!cancelled) setStatus('unconfigured');
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!supabase) return { error: 'خدمة الدخول غير مهيّأة بعد.' };
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { error: translateAuthError(error.message) };
      return { error: null };
    },
    [supabase]
  );

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
  }, [supabase]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, supabase, signIn, signOut }),
    [status, session, supabase, signIn, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
