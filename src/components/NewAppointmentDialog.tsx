import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { buildAppointmentPayload, buildClientPayload, type FieldErrors } from '../lib/appointmentForm';
import { insertAppointment, insertClient, loadClients, type ClientOption } from '../lib/appointmentSchema';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

type ClientMode = 'existing' | 'new';
type CreatedClient = { id: string; fullName: string; phone: string };

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'booked', label: 'محجوز' },
  { value: 'confirmed', label: 'مؤكد' },
  { value: 'completed', label: 'مكتمل' },
  { value: 'cancelled', label: 'ملغي' },
  { value: 'no_show', label: 'لم تحضر' },
];

function digitsOf(value: string): string {
  return value.replace(/[\s\-+()]/g, '');
}

function matchesClient(client: ClientOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (client.fullName.toLowerCase().includes(q)) return true;
  if (!client.phone) return false;
  if (client.phone.toLowerCase().includes(q)) return true;
  const digits = digitsOf(q);
  return digits !== '' && digitsOf(client.phone).includes(digits);
}

function clientLabel(client: ClientOption): string {
  return client.phone ? `${client.fullName || '—'} — ${client.phone}` : client.fullName || '—';
}

export default function NewAppointmentDialog({ open, onClose, onCreated }: Props) {
  const { supabase } = useAuth();

  const [loadState, setLoadState] = useState<{ loading: boolean; clients: ClientOption[]; error: string | null }>({
    loading: false,
    clients: [],
    error: null,
  });
  const [mode, setMode] = useState<ClientMode>('existing');
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [createdClient, setCreatedClient] = useState<CreatedClient | null>(null);
  const [appointmentDate, setAppointmentDate] = useState('');
  const [service, setService] = useState('');
  const [status, setStatus] = useState('booked');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [clientError, setClientError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ text: string; permission: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset the form and load known clients every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setMode('existing');
    setClientSearch('');
    setSelectedClientId('');
    setNewClientName('');
    setNewClientPhone('');
    setCreatedClient(null);
    setAppointmentDate('');
    setService('');
    setStatus('booked');
    setNotes('');
    setFieldErrors({});
    setClientError(null);
    setSaveError(null);
    setSubmitting(false);

    if (!supabase) {
      setLoadState({ loading: false, clients: [], error: null });
      return;
    }
    let active = true;
    setLoadState({ loading: true, clients: [], error: null });
    loadClients(supabase).then((result) => {
      if (!active) return;
      setLoadState({ loading: false, clients: result.clients, error: result.error });
    });
    return () => {
      active = false;
    };
  }, [open, supabase]);

  const filteredClients = useMemo(
    () => loadState.clients.filter((client) => matchesClient(client, clientSearch)),
    [loadState.clients, clientSearch],
  );

  const selectedClient = useMemo(
    () => loadState.clients.find((client) => client.id === selectedClientId) ?? null,
    [loadState.clients, selectedClientId],
  );

  const handleSearchChange = (value: string) => {
    setClientSearch(value);
    setClientError(null);
    if (selectedClientId && selectedClient && !matchesClient(selectedClient, value)) {
      setSelectedClientId('');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || submitting) return;
    setSaveError(null);
    setClientError(null);

    if (mode === 'existing') {
      if (!selectedClientId) {
        setFieldErrors({});
        setClientError('اختر عميلة من القائمة أو استخدمي «عميلة جديدة».');
        return;
      }
    } else if (!createdClient) {
      const clientBuild = buildClientPayload({ fullName: newClientName, phone: newClientPhone });
      setFieldErrors(clientBuild.errors);
      if (Object.keys(clientBuild.errors).length > 0) return;

      setSubmitting(true);
      const created = await insertClient(supabase, clientBuild.payload);
      setSubmitting(false);
      if (!created.ok) {
        setClientError(created.text);
        return;
      }
      setCreatedClient({
        id: created.id,
        fullName: newClientName.trim(),
        phone: newClientPhone.trim(),
      });
      // Continue the same submission using the freshly generated clients.id.
      const appointmentBuild = buildAppointmentPayload({
        clientId: created.id,
        appointmentDate,
        service,
        status,
        notes,
      });
      setFieldErrors(appointmentBuild.errors);
      if (Object.keys(appointmentBuild.errors).length > 0) return;

      setSubmitting(true);
      const outcome = await insertAppointment(supabase, appointmentBuild.payload);
      setSubmitting(false);
      if (!outcome.ok) {
        setSaveError({ text: outcome.text, permission: outcome.permission });
        return;
      }
      onCreated();
      return;
    }

    const clientId = mode === 'existing' ? selectedClientId : (createdClient as CreatedClient).id;
    const appointmentBuild = buildAppointmentPayload({
      clientId,
      appointmentDate,
      service,
      status,
      notes,
    });
    setFieldErrors(appointmentBuild.errors);
    if (Object.keys(appointmentBuild.errors).length > 0) return;

    setSubmitting(true);
    const outcome = await insertAppointment(supabase, appointmentBuild.payload);
    setSubmitting(false);
    if (!outcome.ok) {
      setSaveError({ text: outcome.text, permission: outcome.permission });
      return;
    }
    onCreated();
  };

  if (!open) return null;

  const clientLocked = submitting || createdClient !== null;

  return (
    <div
      className="drawer-overlay drawer-overlay--modal"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-appointment-title">
        <div className="drawer-header">
          <div>
            <h3 id="new-appointment-title">موعد جديد</h3>
            <p className="page-sub">
              يُحفظ في جدولي <span dir="ltr">appointments</span> و<span dir="ltr">clients</span> بالأعمدة المعروفة
              فقط، بدون قراءة المخطط من <span dir="ltr">/rest/v1/</span>.
            </p>
          </div>
          <button type="button" className="btn btn--ghost btn--small" onClick={onClose} disabled={submitting}>
            إغلاق
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field field--wide">
            <span className="field-title">
              <strong>
                العميلة <b className="req-star">*</b>
              </strong>
              <code className="column-code" dir="ltr">
                client_id
              </code>
              <code className="column-code column-code--type" dir="ltr">
                uuid → clients.id
              </code>
            </span>

            <div className="segmented" role="group" aria-label="اختيار العميلة">
              <button
                type="button"
                className={`segmented-btn${mode === 'existing' ? ' is-active' : ''}`}
                onClick={() => {
                  setMode('existing');
                  setClientError(null);
                }}
                disabled={submitting}
              >
                عميلة موجودة
              </button>
              <button
                type="button"
                className={`segmented-btn${mode === 'new' ? ' is-active' : ''}`}
                onClick={() => {
                  setMode('new');
                  setClientError(null);
                }}
                disabled={submitting}
              >
                عميلة جديدة
              </button>
            </div>

            {mode === 'existing' && (
              <div className="relation-fallback">
                <input
                  id="new-appt-client-search"
                  type="search"
                  placeholder="ابحثي بالاسم أو الهاتف…"
                  aria-label="بحث عن العميلة بالاسم أو الهاتف"
                  value={clientSearch}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  disabled={submitting}
                />
                {loadState.loading ? (
                  <select id="new-appt-client_id" disabled>
                    <option value="">جارٍ تحميل العميلات…</option>
                  </select>
                ) : loadState.error ? (
                  <select id="new-appt-client_id" disabled>
                    <option value="">تعذّر تحميل العميلات</option>
                  </select>
                ) : (
                  <select
                    id="new-appt-client_id"
                    aria-label="اختيار العميلة"
                    value={selectedClientId}
                    onChange={(event) => {
                      setSelectedClientId(event.target.value);
                      setClientError(null);
                    }}
                    disabled={submitting}
                    aria-invalid={clientError ? true : undefined}
                  >
                    <option value="">اختر العميلة…</option>
                    {filteredClients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {clientLabel(client)}
                      </option>
                    ))}
                  </select>
                )}

                {selectedClient && !clientSearch.trim() && (
                  <small className="field-hint">
                    المختارة: {selectedClient.fullName || '—'} — <span dir="ltr">{selectedClient.phone || 'بدون هاتف'}</span>
                  </small>
                )}
                {loadState.error && (
                  <pre className="error-exact error-exact--soft" dir="ltr">
                    {loadState.error}
                  </pre>
                )}
                {!loadState.loading && !loadState.error && loadState.clients.length === 0 && (
                  <small className="field-hint">لا توجد عميلات مسجّلة يمكن قراءتها؛ استخدمي «عميلة جديدة».</small>
                )}
                {!loadState.loading &&
                  !loadState.error &&
                  loadState.clients.length > 0 &&
                  filteredClients.length === 0 && (
                    <small className="field-hint">
                      لا توجد نتائج مطابقة للاسم أو الهاتف؛ جرّبي صيغة أخرى أو أضيفي عميلة جديدة.
                    </small>
                  )}
              </div>
            )}

            {mode === 'new' && (
              <div className="relation-fallback">
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="new-client-full_name">
                      <span>
                        الاسم الكامل <b className="req-star">*</b>
                        <code className="column-code" dir="ltr">
                          full_name
                        </code>
                        <code className="column-code column-code--type" dir="ltr">
                          text
                        </code>
                      </span>
                    </label>
                    <input
                      id="new-client-full_name"
                      type="text"
                      autoComplete="off"
                      value={newClientName}
                      onChange={(event) => setNewClientName(event.target.value)}
                      disabled={clientLocked}
                      aria-invalid={fieldErrors.full_name ? true : undefined}
                    />
                    {fieldErrors.full_name && <small className="field-error">{fieldErrors.full_name}</small>}
                  </div>
                  <div className="field">
                    <label htmlFor="new-client-phone">
                      <span>
                        الهاتف <span className="muted-optional">(اختياري)</span>
                        <code className="column-code" dir="ltr">
                          phone
                        </code>
                        <code className="column-code column-code--type" dir="ltr">
                          text
                        </code>
                      </span>
                    </label>
                    <input
                      id="new-client-phone"
                      type="text"
                      inputMode="tel"
                      autoComplete="off"
                      dir="ltr"
                      value={newClientPhone}
                      onChange={(event) => setNewClientPhone(event.target.value)}
                      disabled={clientLocked}
                      aria-invalid={fieldErrors.phone ? true : undefined}
                    />
                    {fieldErrors.phone && <small className="field-error">{fieldErrors.phone}</small>}
                  </div>
                </div>
                {createdClient && (
                  <p className="auto-note">
                    تمت إضافة العميلة «{createdClient.fullName}» إلى جدول <span dir="ltr">clients</span> بمعرّف{' '}
                    <span dir="ltr">{createdClient.id}</span>، وسيُستخدم كـ <span dir="ltr">client_id</span> عند حفظ
                    الموعد.
                  </p>
                )}
              </div>
            )}

            {clientError && (
              <div className="alert alert--error alert--block" role="alert">
                <div>
                  <strong>تعذّر تحديد العميلة</strong>
                  <pre className="error-exact" dir="ltr">
                    {clientError}
                  </pre>
                </div>
              </div>
            )}
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-appt-appointment_date">
                <span>
                  تاريخ الموعد <b className="req-star">*</b>
                  <code className="column-code" dir="ltr">
                    appointment_date
                  </code>
                  <code className="column-code column-code--type" dir="ltr">
                    timestamptz
                  </code>
                </span>
              </label>
              <input
                id="new-appt-appointment_date"
                type="datetime-local"
                value={appointmentDate}
                onChange={(event) => setAppointmentDate(event.target.value)}
                disabled={submitting}
                aria-invalid={fieldErrors.appointment_date ? true : undefined}
              />
              <small className="field-hint">بتوقيت الجهاز؛ يُحوَّل إلى ISO عند الحفظ.</small>
              {fieldErrors.appointment_date && <small className="field-error">{fieldErrors.appointment_date}</small>}
            </div>

            <div className="field">
              <label htmlFor="new-appt-service">
                <span>
                  الخدمة
                  <code className="column-code" dir="ltr">
                    service
                  </code>
                  <code className="column-code column-code--type" dir="ltr">
                    text
                  </code>
                </span>
              </label>
              <input
                id="new-appt-service"
                type="text"
                autoComplete="off"
                value={service}
                onChange={(event) => setService(event.target.value)}
                disabled={submitting}
                aria-invalid={fieldErrors.service ? true : undefined}
              />
              {fieldErrors.service && <small className="field-error">{fieldErrors.service}</small>}
            </div>

            <div className="field">
              <label htmlFor="new-appt-status">
                <span>
                  الحالة
                  <code className="column-code" dir="ltr">
                    status
                  </code>
                  <code className="column-code column-code--type" dir="ltr">
                    text
                  </code>
                </span>
              </label>
              <select
                id="new-appt-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                disabled={submitting}
                aria-invalid={fieldErrors.status ? true : undefined}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className="field-hint">
                القيمة الافتراضية في قاعدة البيانات: <span dir="ltr">booked</span>
              </small>
              {fieldErrors.status && <small className="field-error">{fieldErrors.status}</small>}
            </div>

            <div className="field field--wide">
              <label htmlFor="new-appt-notes">
                <span>
                  ملاحظات
                  <code className="column-code" dir="ltr">
                    notes
                  </code>
                  <code className="column-code column-code--type" dir="ltr">
                    text
                  </code>
                </span>
              </label>
              <textarea
                id="new-appt-notes"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                disabled={submitting}
                aria-invalid={fieldErrors.notes ? true : undefined}
              />
              {fieldErrors.notes && <small className="field-error">{fieldErrors.notes}</small>}
            </div>
          </div>

          {saveError && (
            <div className="alert alert--error alert--block" role="alert" data-testid="save-error">
              <div>
                <strong>تعذّر حفظ الموعد</strong>
                {saveError.permission && (
                  <p>حفظ الموعد محجوب بصلاحيات قاعدة البيانات (RLS). هذا هو الخطأ الحرفي من Supabase:</p>
                )}
                <pre className="error-exact" dir="ltr">
                  {saveError.text}
                </pre>
              </div>
            </div>
          )}

          <p className="auto-note">
            أعمدة تُملأ تلقائيًا في قاعدة البيانات ولا تُرسل مع الطلب:{' '}
            <span dir="ltr">id, user_id, created_at</span>
          </p>

          <div className="modal-actions">
            <button type="submit" className="btn btn--primary" disabled={submitting || !supabase}>
              {submitting ? 'جارٍ الحفظ…' : 'حفظ الموعد'}
            </button>
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={submitting}>
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
