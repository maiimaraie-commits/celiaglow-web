import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import NewAppointmentDialog from '../components/NewAppointmentDialog';
import {
  fetchAppointments,
  formatDateTimeFull,
  isSameDay,
  type Appointment,
  type StatusKey,
} from '../lib/appointments';

type DateFilter = 'all' | 'today' | 'upcoming';

const STATUS_FILTERS: { key: 'all' | StatusKey; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'booked', label: 'محجوز' },
  { key: 'confirmed', label: 'مؤكد' },
  { key: 'pending', label: 'قيد الانتظار' },
  { key: 'completed', label: 'مكتمل' },
  { key: 'cancelled', label: 'ملغي' },
  { key: 'noShow', label: 'لم تحضر' },
];

const FIELD_LABELS: Record<string, string> = {
  id: 'المعرّف',
  createdat: 'تاريخ الإنشاء',
  updatedat: 'آخر تحديث',
  patientname: 'اسم العميلة',
  clientid: 'العميلة',
  fullname: 'الاسم الكامل',
  userid: 'المستخدم',
  createdat: 'تاريخ الإنشاء',
  phone: 'الهاتف',
  appointmentdate: 'تاريخ الموعد',
  date: 'التاريخ',
  appointmenttime: 'وقت الموعد',
  time: 'الوقت',
  service: 'الخدمة',
  doctor: 'الطبيبة',
  status: 'الحالة',
  notes: 'ملاحظات',
};

function labelForKey(key: string): string {
  const nk = key.toLowerCase().replace(/[\s_\-.]+/g, '');
  return FIELD_LABELS[nk] ?? key;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  const text = String(value).trim();
  return text || '—';
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-3.8-3.8" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  );
}

export default function AppointmentsPage() {
  const { supabase } = useAuth();
  const [rows, setRows] = useState<Appointment[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StatusKey>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const result = await fetchAppointments(supabase);
    setRows(result.rows);
    setColumns(result.columns);
    setError(result.error);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    if (!supabase) return;
    setLoading(true);
    fetchAppointments(supabase).then((result) => {
      if (!active) return;
      setRows(result.rows);
      setColumns(result.columns);
      setError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [supabase]);

  const stats = useMemo(() => {
    const now = new Date();
    let today = 0;
    let booked = 0;
    let confirmed = 0;
    let waiting = 0;
    let cancelled = 0;
    for (const row of rows) {
      if (row.dateValue && isSameDay(row.dateValue, now)) today += 1;
      if (row.status.key === 'booked') booked += 1;
      if (row.status.key === 'confirmed') confirmed += 1;
      if (row.status.key === 'pending') waiting += 1;
      if (row.status.key === 'cancelled' || row.status.key === 'noShow') cancelled += 1;
    }
    return { total: rows.length, today, booked, confirmed, waiting, cancelled };
  }, [rows]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status.key !== statusFilter) return false;
      if (dateFilter === 'today') {
        if (!row.dateValue || !isSameDay(row.dateValue, new Date())) return false;
      } else if (dateFilter === 'upcoming') {
        if (!row.dateValue || row.dateValue.getTime() < startOfToday.getTime()) return false;
      }
      if (!query) return true;
      const haystack = [row.patientName, row.phone, row.service, row.status.label, row.notes]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [rows, search, statusFilter, dateFilter]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>المواعيد</h1>
          <p className="page-sub">جدول مواعيد العيادة — قراءة من جدول appointments وإضافة مواعيد جديدة</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setNotice(null);
              setDialogOpen(true);
            }}
          >
            <PlusIcon />
            <span>موعد جديد</span>
          </button>
          <button type="button" className="btn btn--ghost" onClick={load} disabled={loading}>
            <RefreshIcon />
            <span>{loading ? 'جارٍ التحديث…' : 'تحديث'}</span>
          </button>
        </div>
      </header>

      <section className="stats-grid" aria-label="ملخص المواعيد">
        <div className="stat-card">
          <span className="stat-label">إجمالي المواعيد</span>
          <strong className="stat-value">{stats.total}</strong>
          <span className="stat-hint">أحدث {rows.length ? '500' : '0'} موعد من الجدول</span>
        </div>
        <div className="stat-card stat-card--accent">
          <span className="stat-label">مواعيد اليوم</span>
          <strong className="stat-value">{stats.today}</strong>
          <span className="stat-hint">حسب تاريخ الجهاز الحالي</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">محجوزة</span>
          <strong className="stat-value">{stats.booked}</strong>
          <span className="stat-hint">مؤكدة: {stats.confirmed} · قيد الانتظار: {stats.waiting}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">ملغاة أو لم تحضر</span>
          <strong className="stat-value">{stats.cancelled}</strong>
          <span className="stat-hint">تُحدَّث تلقائيًا من حالة الموعد</span>
        </div>
      </section>

      <section className="panel">
        {notice && (
          <div className="alert alert--success alert--block" role="status">
            <div>
              <strong>تم حفظ الموعد</strong>
              <p>{notice}</p>
            </div>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setNotice(null)}>
              إخفاء
            </button>
          </div>
        )}

        <div className="toolbar">
          <div className="search-box">
            <SearchIcon />
            <input
              type="search"
              placeholder="ابحث باسم المريضة أو الهاتف أو الخدمة…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="بحث في المواعيد"
            />
          </div>

          <div className="segmented" role="group" aria-label="تصفية حسب التاريخ">
            {(
              [
                ['all', 'كل التواريخ'],
                ['today', 'اليوم'],
                ['upcoming', 'القادمة'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`segmented-btn${dateFilter === key ? ' is-active' : ''}`}
                onClick={() => setDateFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="chip-row" role="group" aria-label="تصفية حسب الحالة">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`chip${statusFilter === item.key ? ' is-active' : ''}`}
              onClick={() => setStatusFilter(item.key)}
            >
              {item.label}
            </button>
          ))}
          <span className="result-count">{filtered.length} نتيجة</span>
        </div>

        {error && (
          <div className="alert alert--error alert--block" role="alert">
            <div>
              <strong>تعذّر عرض المواعيد</strong>
              <p>{error}</p>
            </div>
            <button type="button" className="btn btn--ghost btn--small" onClick={load}>
              إعادة المحاولة
            </button>
          </div>
        )}

        {loading ? (
          <div className="table-skeleton" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton-row" />
            ))}
          </div>
        ) : !error && rows.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">📅</div>
            <h3>لا توجد مواعيد لعرضها</h3>
            <p>جدول appointments فارغ أو لا تتيح سياسات RLS قراءة أي سجلات لهذا الحساب.</p>
          </div>
        ) : !error ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>العميلة</th>
                  <th>الهاتف</th>
                  <th>التاريخ والوقت</th>
                  <th>الخدمة</th>
                  <th>الحالة</th>
                  <th aria-label="تفاصيل" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} onClick={() => setSelected(row)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSelected(row)}>
                    <td>
                      <div className="cell-primary">
                        <span className="avatar-text" aria-hidden="true">
                          {row.patientName.slice(0, 1)}
                        </span>
                        {row.patientName}
                      </div>
                    </td>
                    <td dir="ltr" className="cell-mono">
                      {row.phone || '—'}
                    </td>
                    <td>
                      <div className="cell-date">{row.dateText}</div>
                      <div className="cell-time">{row.timeText !== '—' ? row.timeText : ''}</div>
                    </td>
                    <td>{row.service || '—'}</td>
                    <td>
                      <span className={`badge badge--${row.status.tone}`}>{row.status.label}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(row);
                        }}
                      >
                        التفاصيل
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {filtered.length === 0 && (
              <div className="empty-inline">لا توجد نتائج مطابقة للبحث أو التصفية الحالية.</div>
            )}
          </div>
        ) : null}
      </section>

      <NewAppointmentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreated={() => {
          setDialogOpen(false);
          setNotice(`تمت إضافة الموعد إلى جدول appointments وعرض قائمة المواعيد المحدّثة.`);
          void load();
        }}
      />

      {selected && (
        <div className="drawer-overlay" onClick={() => setSelected(null)} role="presentation">
          <aside
            className="detail-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="تفاصيل الموعد"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-header">
              <div>
                <div className="drawer-eyebrow">تفاصيل الموعد</div>
                <h3>{selected.patientName}</h3>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSelected(null)} aria-label="إغلاق">
                ✕
              </button>
            </div>

            <dl className="detail-list">
              <div>
                <dt>الحالة</dt>
                <dd>
                  <span className={`badge badge--${selected.status.tone}`}>{selected.status.label}</span>
                </dd>
              </div>
              <div>
                <dt>التاريخ والوقت</dt>
                <dd>{formatDateTimeFull(selected.dateValue, [selected.dateText, selected.timeText].filter((t) => t && t !== '—').join(' — ') || '—')}</dd>
              </div>
              <div>
                <dt>الهاتف</dt>
                <dd dir="ltr">{selected.phone || '—'}</dd>
              </div>
              <div>
                <dt>الخدمة</dt>
                <dd>{selected.service || '—'}</dd>
              </div>
              <div>
                <dt>ملاحظات</dt>
                <dd>{selected.notes || '—'}</dd>
              </div>
            </dl>

            <div className="drawer-section-title">جميع الحقول في السجل</div>
            <dl className="detail-list detail-list--compact">
              {columns.map((col) => (
                <div key={col}>
                  <dt title={col}>{labelForKey(col)}</dt>
                  <dd>{displayValue(selected.raw[col])}</dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>
      )}
    </div>
  );
}
