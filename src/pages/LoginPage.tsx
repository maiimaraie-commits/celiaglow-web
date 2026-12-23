import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import SetupNotice from '../components/SetupNotice';

export default function LoginPage() {
  const { status, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'unconfigured') return <SetupNotice />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (!email.trim() || !password) {
      setError('يُرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);
    if (result.error) setError(result.error);
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-hero-brand">
          <div className="brand-mark brand-mark--light" aria-hidden="true">
            C
          </div>
          <span>CeliaGlow Clinic</span>
        </div>
        <h1>بوابة الموظفين</h1>
        <p>
          مساحة عمل هادئة ومنظّمة لفريق العيادة. سجّلي الدخول لإدارة مواعيد العيادة
          ومتابعتها يوميًا.
        </p>
        <ul className="login-hero-points">
          <li>واجهة عربية بالكامل تعمل من اليمين إلى اليسار</li>
          <li>دخول آمن لحسابات الموظفين عبر Supabase Auth</li>
          <li>قراءة فقط للبيانات — لا تعديل على قاعدة البيانات</li>
        </ul>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={handleSubmit} noValidate>
          <h2>تسجيل الدخول</h2>
          <p className="login-sub">أدخلي بيانات حساب الموظف المعتمد في Supabase</p>

          {error && (
            <div className="alert alert--error" role="alert">
              {error}
            </div>
          )}

          <label className="field">
            <span>البريد الإلكتروني</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="name@celiaglow.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              dir="ltr"
              required
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span>كلمة المرور</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              required
              disabled={submitting}
            />
          </label>

          <button type="submit" className="btn btn--primary btn--full" disabled={submitting}>
            {submitting ? 'جارٍ تسجيل الدخول…' : 'دخول'}
          </button>

          <p className="login-foot">
            الدخول متاح للموظفين فقط. لا يوجد حساب؟ تواصلي مع مسؤول النظام في العيادة.
          </p>
        </form>
      </section>
    </div>
  );
}
