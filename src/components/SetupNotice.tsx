export default function SetupNotice() {
  return (
    <div className="center-screen">
      <div className="setup-card">
        <div className="brand-mark brand-mark--large" aria-hidden="true">
          C
        </div>
        <h1>CeliaGlow Clinic</h1>
        <p className="setup-lead">
          بوابة الموظفين جاهزة، لكنها لم تتصل بمشروع Supabase بعد. أضف القيم التالية في
          إعدادات المشروع لتشغيل تسجيل الدخول وقراءة المواعيد:
        </p>
        <ul className="setup-list" dir="ltr">
          <li>
            <code>SUPABASE_URL</code> — رابط مشروعك (https://&lt;project&gt;.supabase.co)
          </li>
          <li>
            <code>SUPABASE_ANON_KEY</code> — المفتاح العام (anon key) للمشروع
          </li>
        </ul>
        <p className="setup-note">
          من الإعدادات: Settings → Environment variables، أو استخدم زر Connect Supabase.
          لا يقوم التطبيق بإنشاء أو تعديل أي جدول أو بيانات؛ القراءة فقط.
        </p>
      </div>
    </div>
  );
}
