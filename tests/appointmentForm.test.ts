import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFormFields,
  buildInsertPayload,
  buildRowBasedSchema,
  formatDbError,
  initialValues,
  isPermissionError,
  parseOpenApiSchema,
} from '../src/lib/appointmentForm.ts';

// Fixture shaped like the PostgREST OpenAPI description of the existing table.
const spec = {
  openapi: '3.0.3',
  components: {
    schemas: {
      appointments: {
        type: 'object',
        properties: {
          id: { type: 'integer', format: 'int4', description: 'Note:\nThis is a Primary Key.<pk/>', default: 'nextval(\'public.appointments_id_seq\'::regclass)' },
          created_at: { type: 'string', format: 'timestamptz', default: 'now()' },
          patient_name: { type: 'string', format: 'text' },
          phone: { type: 'string', format: 'text' },
          doctor_id: { type: 'integer', format: 'int4', description: 'Note:\nThis is a Foreign Key to `doctors.id`.<fk table=\'doctors\' column=\'id\'/>' },
          appointment_date: { type: 'string', format: 'date' },
          appointment_time: { type: 'string', format: 'time' },
          status: { type: 'string', format: 'text', default: "'pending'::text" },
          notes: { type: 'string', format: 'text' },
          reminder_sent: { type: 'boolean', format: 'bool', default: 'false' },
        },
      },
    },
  },
};

function appointmentFields() {
  const schema = parseOpenApiSchema(spec, 'appointments');
  assert.ok(schema, 'schema should parse');
  return schema;
}

test('parses primary key, defaults, types and foreign keys from the real schema shape', () => {
  const schema = appointmentFields();
  assert.equal(schema.source, 'openapi');
  assert.equal(schema.columns.length, 10);
  const byName = new Map(schema.columns.map((c) => [c.name, c]));
  assert.equal(byName.get('id')?.isPrimaryKey, true);
  assert.equal(byName.get('id')?.hasDefault, true);
  assert.equal(byName.get('id')?.defaultLiteral, null);
  assert.equal(byName.get('doctor_id')?.relation?.table, 'doctors');
  assert.equal(byName.get('doctor_id')?.relation?.column, 'id');
  assert.equal(byName.get('appointment_date')?.kind, 'date');
  assert.equal(byName.get('appointment_time')?.kind, 'time');
  assert.equal(byName.get('reminder_sent')?.kind, 'boolean');
  assert.equal(byName.get('status')?.defaultLiteral, 'pending');
  assert.equal(byName.get('reminder_sent')?.defaultLiteral, 'false');
});

test('form fields exclude generated PK and timestamp metadata, keeping real columns', () => {
  const { fields, autoColumns } = buildFormFields(appointmentFields());
  assert.deepEqual(autoColumns.map((c) => c.name), ['id', 'created_at']);
  assert.deepEqual(
    fields.map((c) => c.name),
    ['patient_name', 'phone', 'doctor_id', 'appointment_date', 'appointment_time', 'status', 'notes', 'reminder_sent']
  );
});

test('initial values prefill only concrete literal defaults', () => {
  const { fields } = buildFormFields(appointmentFields());
  const values = initialValues(fields);
  assert.equal(values.status, 'pending');
  assert.equal(values.reminder_sent, 'false');
  assert.equal(values.patient_name, '');
  assert.equal(values.doctor_id, '');
});

test('builds insert payload with real column names and typed values', () => {
  const { fields } = buildFormFields(appointmentFields());
  const values = {
    patient_name: '  سارة علي  ',
    phone: '0555123456',
    doctor_id: '7',
    appointment_date: '2026-05-04',
    appointment_time: '14:30',
    status: 'confirmed',
    notes: '',
    reminder_sent: 'true',
  };
  const { payload, errors } = buildInsertPayload(fields, values);
  assert.deepEqual(errors, {});
  assert.deepEqual(payload, {
    patient_name: 'سارة علي',
    phone: '0555123456',
    doctor_id: '7',
    appointment_date: '2026-05-04',
    appointment_time: '14:30',
    status: 'confirmed',
    reminder_sent: true,
  });
  // Empty optional column is omitted so the database default applies.
  assert.equal('notes' in payload, false);
  // Generated columns never appear in the payload.
  assert.equal('id' in payload, false);
  assert.equal('created_at' in payload, false);
});

test('validates types before sending anything to the database', () => {
  const { fields } = buildFormFields(appointmentFields());
  const { payload, errors } = buildInsertPayload(fields, {
    patient_name: 'نورة',
    doctor_id: 'abc',
    appointment_date: '04/05/2026',
    appointment_time: '25:99',
    reminder_sent: 'maybe',
    status: 'pending',
  });
  assert.equal(payload.patient_name, 'نورة');
  assert.ok(errors.doctor_id);
  assert.ok(errors.appointment_date);
  assert.ok(errors.appointment_time);
  assert.ok(errors.reminder_sent);
  assert.equal(Object.keys(payload).length, 2);
});

test('required columns (explicit NOT NULL without default) are enforced', () => {
  const schema = parseOpenApiSchema(
    {
      definitions: {
        appointments: {
          required: ['patient_name'],
          properties: {
            patient_name: { type: 'string', format: 'text' },
            notes: { type: 'string', format: 'text', nullable: true },
          },
        },
      },
    },
    'appointments'
  );
  assert.ok(schema);
  const { fields } = buildFormFields(schema);
  const { errors } = buildInsertPayload(fields, { patient_name: '', notes: 'x' });
  assert.deepEqual(errors, { patient_name: 'هذا الحقل مطلوب' });
});

test('rows fallback builds fields without inventing columns and skips metadata', () => {
  const schema = buildRowBasedSchema(['id', 'created_at', 'patient_name', 'appointment_date', 'notes'], 'appointments');
  const { fields, autoColumns } = buildFormFields(schema);
  assert.deepEqual(autoColumns.map((c) => c.name), ['id', 'created_at']);
  assert.deepEqual(fields.map((c) => c.name), ['patient_name', 'appointment_date', 'notes']);
  assert.equal(fields.find((c) => c.name === 'appointment_date')?.kind, 'date');
  assert.ok(schema.warnings.length > 0);
});

test('exact provider error text is preserved verbatim', () => {
  const permission = {
    code: '42501',
    message: 'permission denied for table appointments',
    details: null,
    hint: 'Grant the required privileges to the current role with: GRANT INSERT ON public.appointments TO authenticated;',
  };
  const text = formatDbError(permission);
  assert.equal(
    text,
    [
      'code: 42501',
      'message: permission denied for table appointments',
      'hint: Grant the required privileges to the current role with: GRANT INSERT ON public.appointments TO authenticated;',
    ].join('\n')
  );
  assert.equal(isPermissionError(permission), true);

  const rls = { code: '42501', message: 'new row violates row-level security policy for table "appointments"' };
  assert.equal(isPermissionError(rls), true);

  const other = { code: '23502', message: 'null value in column "patient_name" violates not-null constraint' };
  assert.equal(isPermissionError(other), false);
  assert.equal(formatDbError(other), 'code: 23502\nmessage: null value in column "patient_name" violates not-null constraint');
});
