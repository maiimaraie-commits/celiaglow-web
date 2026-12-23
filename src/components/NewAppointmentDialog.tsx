import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  buildFormFields,
  buildInsertPayload,
  initialValues,
  type AppointmentColumn,
  type AppointmentSchema,
  type Relation,
} from '../lib/appointmentForm';
import {
  TABLE,
  insertAppointment,
  loadAppointmentSchema,
  loadRelationOptions,
  type RelationOption,
} from '../lib/appointmentSchema';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

type LoadState =
  | { phase: 'loading' }
  | { phase: 'error'; text: string; warnings: string[] }
  | { phase: 'ready'; schema: AppointmentSchema };

type RelationStateEntry = { loading: boolean; options: RelationOption[]; error: string | null };
type SaveError = { text: string; permission: boolean };

const COLUMN_LABELS: Record<string, string> = {
  id: 'المعرّف',
  createdat: 'تاريخ الإنشاء',
  updatedat: 'آخر تحديث',
  patientname: 'اسم المريضة',
  patientid: 'المريضة',
  name: 'الاسم',
  fullname: 'الاسم الكامل',
  phone: 'الهاتف',
  phonenumber: 'رقم الهاتف',
  mobile: 'الجوال',
  email: 'البريد الإلكتروني',
  date: 'التاريخ',
  appointmentdate: 'تاريخ الموعد',
  appointmentday: 'يوم الموعد',
  time: 'الوقت',
  appointmenttime: 'وقت الموعد',
  starttime: 'وقت البدء',
  endtime: 'وقت الانتهاء',
  durationminutes: 'المدة (بالدقائق)',
  duration: 'المدة',
  service: 'الخدمة',
  servicename: 'الخدمة',
  serviceid: 'الخدمة',
  treatment: 'الخدمة',
  doctor: 'الطبيبة',
  doctorname: 'الطبيبة',
  doctorid: 'الطبيبة',
  status: 'الحالة',
  notes: 'ملاحظات',
  note: 'ملاحظة',
  description: 'الوصف',
  price: 'السعر',
  amount: 'المبلغ',
  age: 'العمر',
  gender: 'الجنس',
  address: 'العنوان',
};

function labelForColumn(name: string): string {
  const normalized = name.toLowerCase().replace(/[\s_\-.]+/g, '');
  return COLUMN_LABELS[normalized] ?? name;
}

function relationKey(relation: Relation): string {
  return `${relation.table}.${relation.column}`;
}

function ExactError({ text, soft = false }: { text: string; soft?: boolean }) {
  return (
    <pre className={`error-exact${soft ? ' error-exact--soft' : ''}`} dir="ltr">
      {text}
    </pre>
  );
}

function Diagnostics({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="schema-warnings">
      <span>تفاصيل القراءة:</span>
      {items.map((item, index) => (
        <ExactError key={index} text={item} soft />
      ))}
    </div>
  );
}

export default function NewAppointmentDialog({ open, onClose, onCreated }: Props) {
  const { supabase, session } = useAuth();
  const [load, setLoad] = useState<LoadState>({ phase: 'loading' });
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [relations, setRelations] = useState<Record<string, RelationStateEntry>>({});
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const schema = load.phase === 'ready' ? load.schema : null;
  const { fields, autoColumns } = useMemo(
    () => (schema ? buildFormFields(schema) : { fields: [], autoColumns: [] }),
    [schema]
  );

  // Read the real columns and relations of the existing table when the dialog opens.
  useEffect(() => {
    if (!open || !supabase) return;
    let active = true;
    setLoad({ phase: 'loading' });
    setValues({});
    setFieldErrors({});
    setRelations({});
    setSaveError(null);
    setSubmitting(false);

    loadAppointmentSchema(supabase, session).then((result) => {
      if (!active) return;
      if (result.error) {
        setLoad({ phase: 'error', text: result.error, warnings: result.warnings });
        return;
      }
      if (!result.schema) {
        setLoad({ phase: 'error', text: `تعذّر قراءة تعريف جدول ${TABLE} من قاعدة البيانات.`, warnings: result.warnings });
        return;
      }
      const built = buildFormFields(result.schema);
      setValues(initialValues(built.fields));
      setLoad({ phase: 'ready', schema: result.schema });
    });

    return () => {
      active = false;
    };
  }, [open, supabase, session]);

  // Load read-only dropdown options for foreign key columns.
  useEffect(() => {
    if (!open || !supabase || !schema) return;
    const wanted = new Map<string, Relation>();
    for (const field of fields) {
      if (field.relation && !field.isArray) wanted.set(relationKey(field.relation), field.relation);
    }
    if (wanted.size === 0) return;
    let active = true;
    for (const [key, relation] of wanted) {
      setRelations((prev) => ({ ...prev, [key]: { loading: true, options: [], error: null } }));
      loadRelationOptions(supabase, relation).then((result) => {
        if (!active) return;
        setRelations((prev) => ({
          ...prev,
          [key]: { loading: false, options: result.options, error: result.error },
        }));
      });
    }
    return () => {
      active = false;
    };
  }, [open, supabase, schema, fields]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const setValue = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || fields.length === 0) return;
    setSaveError(null);
    const { payload, errors } = buildInsertPayload(fields, values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSubmitting(true);
    const outcome = await insertAppointment(supabase, payload);
    setSubmitting(false);
    if (!outcome.ok) {
      setSaveError({ text: outcome.text, permission: outcome.permission });
      return;
    }
    onCreated();
  };

  const renderControl = (column: AppointmentColumn) => {
    const value = values[column.name] ?? '';
    const onChange = (event: { target: { value: string } }) => setValue(column.name, event.target.value);
    const common = {
      id: `new-appt-${column.name}`,
      value,
      onChange,
      disabled: submitting,
      'aria-invalid': fieldErrors[column.name] ? true : undefined,
    };

    if (column.kind === 'boolean' && column.enumValues.length === 0) {
      return (
        <select {...common}>
          <option value="">{column.required ? 'اختر…' : '— القيمة الافتراضية من قاعدة البيانات —'}</option>
          <option value="true">نعم</option>
          <option value="false">لا</option>
        </select>
      );
    }

    if (column.enumValues.length > 0) {
      return (
        <select {...common}>
          <option value="">{column.required ? 'اختر…' : '— بدون تحديد —'}</option>
          {column.enumValues.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }

    if (column.relation && !column.isArray) {
      const key = relationKey(column.relation);
      const entry = relations[key];
      if (entry?.loading) {
        return (
          <select {...common} disabled>
            <option value="">جارٍ تحميل خيارات {column.relation.table}…</option>
          </select>
        );
      }
      if (entry && entry.error) {
        return (
          <div className="relation-fallback">
            <input {...common} type="text" dir="ltr" placeholder={column.relation.column} />
            <ExactError text={entry.error} soft />
          </div>
        );
      }
      return (
        <select {...common}>
          <option value="">
            {column.required ? 'اختر…' : `— بدون تحديد (${column.relation.table}) —`}
          </option>
          {(entry?.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }

    if (column.kind === 'longtext' || column.kind === 'json') {
      return (
        <textarea
          {...common}
          rows={3}
          dir={column.kind === 'json' ? 'ltr' : undefined}
          placeholder={column.kind === 'json' ? '{ }' : undefined}
        />
      );
    }

    if (column.kind === 'date') return <input {...common} type="date" />;
    if (column.kind === 'time') return <input {...common} type="time" />;
    if (column.kind === 'datetime') return <input {...common} type="datetime-local" />;
    if (column.kind === 'integer') return <input {...common} type="text" inputMode="numeric" dir="ltr" />;
    if (column.kind === 'number') return <input {...common} type="text" inputMode="decimal" dir="ltr" />;
    if (column.kind === 'email') return <input {...common} type="text" inputMode="email" dir="ltr" />;
    if (column.kind === 'phone') return <input {...common} type="text" inputMode="tel" dir="ltr" />;
    if (column.kind === 'uuid') return <input {...common} type="text" dir="ltr" />;
    return (
      <input
        {...common}
        type="text"
        dir={column.isArray ? 'ltr' : undefined}
        placeholder={column.isArray ? 'قيم متعددة مفصولة بفاصلة ( , )' : undefined}
      />
    );
  };

  const renderField = (column: AppointmentColumn) => {
    const wide = column.kind === 'longtext' || column.kind === 'json' || column.isArray;
    const hints: string[] = [];
    if (column.relation) hints.push(`مفتاح أجنبي → ${column.relation.table}.${column.relation.column}`);
    if (column.hasDefault && column.defaultLiteral === null && column.defaultValue) {
      hints.push(`القيمة الافتراضية من قاعدة البيانات: ${column.defaultValue}`);
    }
    if (column.isArray) hints.push('عمود مصفوفة: اكتب كل قيمة ثم افصل بينها بفاصلة');
    return (
      <div key={column.name} className={`field${wide ? ' field--wide' : ''}`}>
        <label htmlFor={`new-appt-${column.name}`}>
          <span>
            {labelForColumn(column.name)}
            {column.required && <b className="req-star"> *</b>}
            <code className="column-code" dir="ltr">
              {column.name}
            </code>
            <code className="column-code column-code--type" dir="ltr">
              {column.isArray ? `${column.pgType || column.kind}[]` : column.pgType || column.kind}
            </code>
          </span>
        </label>
        {renderControl(column)}
        {hints.length > 0 && <small className="field-hint">{hints.join(' • ')}</small>}
        {fieldErrors[column.name] && <small className="field-error">{fieldErrors[column.name]}</small>}
      </div>
    );
  };

  return (
    <div className="drawer-overlay drawer-overlay--modal" role="presentation" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-appointment-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-header">
          <div>
            <div className="drawer-eyebrow">إضافة سجل إلى جدول {TABLE}</div>
            <h3 id="new-appointment-title">موعد جديد</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="إغلاق">
            ✕
          </button>
        </div>

        {load.phase === 'loading' && (
          <div className="modal-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            <p>جارٍ قراءة أعمدة جدول {TABLE} وعلاقاته من قاعدة البيانات…</p>
          </div>
        )}

        {load.phase === 'error' && (
          <div className="alert alert--error alert--block" role="alert">
            <div>
              <strong>تعذّر قراءة تعريف جدول {TABLE}</strong>
              <ExactError text={load.text} />
              <Diagnostics items={load.warnings} />
              <p>لم يتم إنشاء أي جدول أو تغيير أي سياسة؛ الحقول تُبنى دائمًا من الجدول الموجود فقط.</p>
            </div>
          </div>
        )}

        {load.phase === 'ready' && fields.length === 0 && (
          <div className="alert alert--error alert--block" role="alert">
            <div>
              <strong>لم تُقرأ أي أعمدة لجدول {TABLE}</strong>
              <p>{load.schema.sourceNote}</p>
              <p>
                الخدمة لم تُظهر مواصفات الأعمدة (تعريف REST)، والجدول فارغ فلا يمكن قراءة أسماء الأعمدة من صفوفه.
                لم يتم افتراض أي أسماء أعمدة ولم يتم إنشاء أو تعديل أي شيء.
              </p>
              <Diagnostics items={load.schema.warnings} />
            </div>
          </div>
        )}

        {load.phase === 'ready' && fields.length > 0 && (
          <form onSubmit={handleSubmit} noValidate>
            <p className="schema-meta">
              <span>{load.schema.sourceNote}</span>
              <span className="meta-pill">
                المصدر: {load.schema.source === 'openapi' ? 'مواصفات REST للجدول' : 'صفوف الجدول الفعلية'}
              </span>
              <span className="meta-pill">الحقول: {fields.length}</span>
            </p>

            <Diagnostics items={load.schema.warnings} />

            <div className="form-grid">{fields.map(renderField)}</div>

            {autoColumns.length > 0 && (
              <p className="auto-note">
                أعمدة تُملأ تلقائيًا من قاعدة البيانات أو تُدار داخليًا ولا تظهر في النموذج:{' '}
                <span dir="ltr">{autoColumns.map((column) => column.name).join(', ')}</span>
              </p>
            )}

            {saveError && (
              <div className="alert alert--error alert--block" role="alert" data-testid="save-error">
                <div>
                  <strong>
                    {saveError.permission
                      ? 'صلاحيات الحساب لا تسمح بالحفظ — لم يتغيّر أي شيء في قاعدة البيانات'
                      : 'تعذّر حفظ الموعد'}
                  </strong>
                  <ExactError text={saveError.text} />
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={submitting}>
                إلغاء
              </button>
              <button type="submit" className="btn btn--primary" disabled={submitting}>
                {submitting ? 'جارٍ الحفظ…' : 'حفظ الموعد'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
