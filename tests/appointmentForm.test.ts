import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPOINTMENTS_SCHEMA,
  CLIENTS_SCHEMA,
  buildAppointmentPayload,
  buildClientPayload,
  buildFormFields,
  buildInsertPayload,
  formatDbError,
  initialValues,
  isPermissionError,
} from '../src/lib/appointmentForm.ts';

const CLIENT_UUID = 'b3c1a2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const BANNED = ['id', 'user_id', 'created_at'];

test('known appointments schema declares the given columns only', () => {
  const names = APPOINTMENTS_SCHEMA.columns.map((c) => c.name);
  assert.deepEqual(names, [
    'id',
    'user_id',
    'client_id',
    'appointment_date',
    'service',
    'status',
    'notes',
    'created_at',
  ]);
  const byName = new Map(APPOINTMENTS_SCHEMA.columns.map((c) => [c.name, c]));
  assert.equal(byName.get('client_id')?.required, true);
  assert.equal(byName.get('client_id')?.kind, 'uuid');
  assert.deepEqual(byName.get('client_id')?.relation, { table: 'clients', column: 'id' });
  assert.equal(byName.get('appointment_date')?.required, true);
  assert.equal(byName.get('appointment_date')?.kind, 'datetime');
  assert.equal(byName.get('status')?.defaultLiteral, 'booked');
  assert.equal(byName.get('user_id')?.hasDefault, true);
});

test('appointments form fields exclude id, user_id and created_at', () => {
  const { fields, autoColumns } = buildFormFields(APPOINTMENTS_SCHEMA);
  assert.deepEqual(autoColumns.map((c) => c.name), ['id', 'user_id', 'created_at']);
  assert.deepEqual(fields.map((c) => c.name), ['client_id', 'appointment_date', 'service', 'status', 'notes']);
});

test('initial values prefill the booked status default', () => {
  const { fields } = buildFormFields(APPOINTMENTS_SCHEMA);
  const values = initialValues(fields);
  assert.equal(values.status, 'booked');
  assert.equal(values.client_id, '');
  assert.equal(values.appointment_date, '');
});

test('appointment payload uses client_id + timestamptz and never generated columns', () => {
  const localDate = '2026-05-04T14:30';
  const { payload, errors } = buildAppointmentPayload({
    clientId: CLIENT_UUID,
    appointmentDate: localDate,
    service: '  تنظيف بشرة ',
    status: 'booked',
    notes: '  ',
  });
  assert.deepEqual(errors, {});
  assert.deepEqual(payload, {
    client_id: CLIENT_UUID,
    appointment_date: new Date(localDate).toISOString(),
    service: 'تنظيف بشرة',
    status: 'booked',
  });
  assert.equal('notes' in payload, false);
  for (const banned of BANNED) assert.equal(banned in payload, false);
});

test('appointment validation rejects missing or invalid client_id, date and status', () => {
  const missing = buildAppointmentPayload({
    clientId: '',
    appointmentDate: '',
    service: '',
    status: '',
    notes: '',
  });
  assert.deepEqual(missing.payload, {});
  assert.equal(missing.errors.client_id, 'هذا الحقل مطلوب');
  assert.equal(missing.errors.appointment_date, 'هذا الحقل مطلوب');
  assert.equal('status' in missing.errors, false);

  const invalid = buildAppointmentPayload({
    clientId: 'not-a-uuid',
    appointmentDate: '2026-02-30T25:99',
    service: '',
    status: 'bogus',
    notes: '',
  });
  assert.deepEqual(invalid.payload, {});
  assert.ok(invalid.errors.client_id);
  assert.ok(invalid.errors.appointment_date);
  assert.ok(invalid.errors.status);
});

test('clients schema keeps full_name required, phone optional and hides generated columns', () => {
  const { fields, autoColumns } = buildFormFields(CLIENTS_SCHEMA);
  assert.deepEqual(autoColumns.map((c) => c.name), ['id', 'user_id', 'created_at']);
  assert.equal(fields.some((c) => c.name === 'id' || c.name === 'user_id' || c.name === 'created_at'), false);
  const fullName = fields.find((c) => c.name === 'full_name');
  const phone = fields.find((c) => c.name === 'phone');
  assert.equal(fullName?.required, true);
  assert.equal(fullName?.kind, 'text');
  assert.equal(phone?.required, false);
  assert.equal(phone?.kind, 'text');
  assert.equal(fields.some((c) => c.name === 'age' && c.kind === 'integer'), true);
});

test('new client payload sends full_name and optional phone only', () => {
  const withPhone = buildClientPayload({ fullName: '  سارة علي ', phone: ' 0555123456 ' });
  assert.deepEqual(withPhone.errors, {});
  assert.deepEqual(withPhone.payload, { full_name: 'سارة علي', phone: '0555123456' });
  for (const banned of BANNED) assert.equal(banned in withPhone.payload, false);

  const withoutPhone = buildClientPayload({ fullName: 'نورة', phone: '' });
  assert.deepEqual(withoutPhone.errors, {});
  assert.deepEqual(withoutPhone.payload, { full_name: 'نورة' });

  const missingName = buildClientPayload({ fullName: '   ', phone: '055' });
  assert.equal(missingName.errors.full_name, 'هذا الحقل مطلوب');
});

test('generated columns are dropped even if passed in the field list', () => {
  const base = buildFormFields(APPOINTMENTS_SCHEMA).fields;
  const withForbidden = [
    { ...base[0], name: 'id', required: false },
    { ...base[0], name: 'user_id', required: false },
    { ...base[1], name: 'created_at', required: false },
    ...base,
  ];
  const { payload, errors } = buildInsertPayload(withForbidden, {
    client_id: CLIENT_UUID,
    appointment_date: '2026-05-04T14:30',
    id: '0b0d3a3c-1111-4222-8333-444444444444',
    user_id: '0b0d3a3c-1111-4222-8333-444444444444',
    created_at: '2026-01-01T00:00:00.000Z',
    service: '',
    status: '',
    notes: '',
  });
  assert.deepEqual(errors, {});
  assert.deepEqual(Object.keys(payload).sort(), ['appointment_date', 'client_id']);
});

test('provider errors keep their exact code and message', () => {
  const text = formatDbError({
    code: '42501',
    message: 'new row violates row-level security policy for table "appointments"',
    details: 'detail',
    hint: 'hint',
  });
  assert.equal(
    text,
    'code: 42501\nmessage: new row violates row-level security policy for table "appointments"\ndetails: detail\nhint: hint',
  );
  assert.equal(formatDbError({}), 'unknown database error');
  assert.equal(isPermissionError({ code: '42501' }), true);
  assert.equal(isPermissionError({ message: 'permission denied for table clients' }), true);
  assert.equal(isPermissionError({ code: '23503', message: 'violates foreign key constraint' }), false);
});
