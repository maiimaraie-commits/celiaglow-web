# CeliaGlow Clinic — بوابة الموظفين

واجهة عربية (RTL) مصممة لشاشات اللابتوب، بقائمة جانبية وصفحات بعرض كامل.

## التشغيل المحلي

```bash
npm install
npm run build
SUPABASE_URL=https://<project>.supabase.co SUPABASE_ANON_KEY=<anon-key> npm start
```

- `npm run dev` — وضع التطوير (Vite على المنفذ 5173 مع بروكسي `/api`).
- `npm run build` — فحص TypeScript ثم بناء الواجهة إلى `dist/`.
- `npm start` — خادم Express يقدّم `dist/` والـ API على `0.0.0.0:$PORT`.

## متغيرات البيئة

| المتغير | الوصف |
| --- | --- |
| `SUPABASE_URL` | رابط مشروع Supabase (`https://<project>.supabase.co`) |
| `SUPABASE_ANON_KEY` | المفتاح العام (anon key) |
| `PORT` | منفذ الخادم (افتراضيًا 3000) |

تُقرأ القيم من بيئة الخادم عبر `/api/config` لحظة التشغيل، ولا تُضمَّن في حزمة الواجهة.

## البنية

- `server.js` — خادم Express: `/api/health`، `/api/config`، وخدمة SPA مع ترويسات أمان.
- `src/lib/config.ts` — تحميل الإعدادات من الخادم.
- `src/lib/supabase.ts` — إنشاء عميل Supabase بالمفتاح العام.
- `src/context/AuthContext.tsx` — جلسة Supabase Auth (دخول بكلمة مرور للموظفين، خروج).
- `src/lib/appointments.ts` — قراءة جدول `appointments` بعمليات `SELECT` فقط مع مطابقة مرنة لأسماء الأعمدة وحالات عربية.
- `src/components/Layout.tsx` — القائمة الجانبية والتخطيط العام.
- `src/pages/LoginPage.tsx` — تسجيل الدخول.
- `src/pages/AppointmentsPage.tsx` — صفحة المواعيد: بطاقات ملخص، بحث، تصفية بالتاريخ والحالة، جدول، ولوحة تفاصيل.

## قاعدة البيانات

التطبيق **للقراءة فقط**: لا ينشئ ولا يعدّل ولا يحذف جداول أو بيانات. يقرأ من الجدول
`appointments` معتمدًا على صلاحيات RLS الممنوحة لحسابات الموظفين المسجّلين.
