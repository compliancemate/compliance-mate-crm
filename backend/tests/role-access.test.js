// Real HTTP routes and JWT auth; model storage is isolated in memory.
const test = require('node:test'),
  assert = require('node:assert/strict');
const mongoose = require('mongoose'),
  jwt = require('jsonwebtoken'),
  bcrypt = require('bcryptjs');
const path = require('path');
require('module-alias').addAlias('@', path.resolve(__dirname, '../src'));
process.env.JWT_SECRET = 'test-only-secret';
process.env.OPENAI_API_KEY = 'test-only';
process.env.GOOGLE_SHEETS_SYNC_TOKEN = 'test-google-sheets-sync-token-32chars';
for (const file of require('glob').globSync('src/models/**/*.js')) require(path.resolve(file));
const User = mongoose.model('Admin'),
  Password = mongoose.model('AdminPassword'),
  Lead = mongoose.model('Lead');
const id = () => new mongoose.Types.ObjectId().toString();
const users = ['owner', 'employee', 'employee'].map((role, i) => ({
  _id: id(),
  name: `User ${i}`,
  email: `u${i}@example.com`,
  role,
  enabled: true,
  removed: false,
}));
const passwords = [],
  leads = [];
const [admin, a, b] = users;
const tokens = users.map((u) => {
  const token = jwt.sign({ id: u._id }, process.env.JWT_SECRET);
  passwords.push({
    user: u._id,
    salt: 'salt',
    password: bcrypt.hashSync('saltpassword123', 4),
    removed: false,
    loggedSessions: [token],
  });
  return token;
});
const same = (a, b) => (a == null && b == null) || String(a) === String(b);
const match = (r, f) =>
  Object.entries(f).every(([k, v]) => {
    if (v && typeof v === 'object' && !(v instanceof mongoose.Types.ObjectId)) {
      if ('$in' in v) return v.$in.some((x) => same(r[k], x));
      return (!('$ne' in v) || !same(r[k], v.$ne)) && (!('$type' in v) || typeof r[k] === v.$type);
    }
    return same(r[k], v);
  });
const query = (v) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  exec() {
    return Promise.resolve(v);
  },
  then(ok, fail) {
    return Promise.resolve(v).then(ok, fail);
  },
});
for (const [Model, store] of [
  [User, users],
  [Password, passwords],
  [Lead, leads],
]) {
  Model.find = (f) => query(store.filter((x) => match(x, f || {})));
  Model.findOne = (f) => query(store.find((x) => match(x, f)) || null);
  Model.findById = (key) => query(store.find((x) => same(x._id, key)) || null);
  Model.exists = async (f) => store.some((x) => match(x, f));
  Model.countDocuments = async (f) => store.filter((x) => match(x, f)).length;
  Model.create = async (fields) => {
    const doc = new Model(fields),
      error = doc.validateSync();
    if (error) throw error;
    const v = {
      ...doc.toObject(),
      _id: String(doc._id),
      save: async function () {
        return this;
      },
    };
    store.push(v);
    return v;
  };
  Model.findOneAndUpdate = (f, u, o = {}) => {
    const d = store.find((x) => match(x, f));
    if (d && o.runValidators) {
      const e = new Model({ ...d, ...u.$set }).validateSync();
      if (e) throw e;
    }
    if (d) {
      Object.assign(d, u.$set || u);
      if (u.$push)
        for (const [k, v] of Object.entries(u.$push))
          v?.$each ? (d[k] = [...d[k], ...v.$each].slice(v.$slice)) : d[k].push(v);
    }
    return query(d || null);
  };
  Model.updateOne = async (f, u) => {
    const d = store.find((x) => match(x, f));
    if (d) Object.assign(d, u.$set);
    return { modifiedCount: d ? 1 : 0 };
  };
  Model.updateMany = async (f, u) => {
    const rows = store.filter((x) => match(x, f));
    rows.forEach((x) => Object.assign(x, u.$set));
    return { matchedCount: rows.length, modifiedCount: rows.length };
  };
  Model.deleteOne = async (f) => {
    const i = store.findIndex((x) => match(x, f));
    if (i >= 0) store.splice(i, 1);
  };
  Model.findByIdAndDelete = async (key) => {
    const i = store.findIndex((x) => same(x._id, key));
    return i >= 0 ? store.splice(i, 1)[0] : null;
  };
}
for (const u of users)
  u.save = async function () {
    return this;
  };
Lead.deleteMany = async (filter) => {
  const before = leads.length;
  for (let i = leads.length - 1; i >= 0; i--) if (match(leads[i], filter)) leads.splice(i, 1);
  return { deletedCount: before - leads.length };
};
Lead.aggregate = async () => {
  const m = new Map();
  leads
    .filter((x) => !x.assignedUser && x.assignedTo)
    .forEach((x) => m.set(x.assignedTo, (m.get(x.assignedTo) || 0) + 1));
  return [...m].map(([_id, count]) => ({ _id, count }));
};
const app = require('../src/app');
mongoose.model('LeadAllocation').findOneAndUpdate = async () => null;
let base;
const req = async (route, t, method = 'GET', body) => {
  const r = await fetch(base + route, {
    method,
    headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), 'Content-Type': 'application/json' },
    ...(body && method !== 'GET' ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, data: await r.json() };
};
test('role access and data preservation through real application routes', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/crm/backend`;
  try {
    const [ta, te, tb] = tokens;
    const root = await fetch(new URL("/", base), { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/crm/");
    assert.equal((await req('/lead')).status, 401);
    assert.equal(
      (await req('/api/login', null, 'POST', { email: a.email, password: 'password123' })).data
        .result.role,
      'employee'
    );
    const la = (
      await req('/lead', te, 'POST', {
        leadName: 'A',
        status: 'not_interested',
        assignedUser: b._id,
        createdBy: b._id,
        updates: [{ message: 'keep note' }],
        followUps: [{ date: new Date().toISOString(), message: 'keep follow-up' }],
      })
    ).data.data;
    assert.equal(String(la.assignedUser), a._id);
    assert.equal(String(la.createdBy), a._id);
    const lb = (
      await req('/lead', ta, 'POST', {
        leadName: 'B',
        status: 'not_interested',
        assignedUser: b._id,
      })
    ).data.data;
    assert.equal((await req('/lead', ta)).data.data.length, 2);
    assert.equal((await req('/lead', te)).data.data.length, 1);
    for (const [url, method] of [
      [`/lead/${lb._id}`, 'GET'],
      [`/lead/${lb._id}`, 'PUT'],
      [`/api/lead/read/${lb._id}`, 'GET'],
      [`/api/lead/update/${lb._id}`, 'PATCH'],
    ])
      assert.equal((await req(url, te, method, { leadName: 'stolen' })).status, 404, url);
    const project = {
      projectValue: 123456,
      capacityTpd: 15,
      priority: 'Hot',
      projectState: 'Maharashtra',
      district: 'Pune',
      city: 'Baramati',
      landAvailability: 'Owned',
      feedstocks: ['Press Mud', 'Cattle Dung'],
      investmentBudget: 'Above ₹10 Crore',
      financing: 'Both',
      timeline: 'Within 3 Months',
      requirements: ['Plant Setup'],
    };
    const pathToLead = '/lead/' + la._id;
    assert.equal((await req(pathToLead, tb, 'PUT', project)).status, 404);
    assert.equal((await req(pathToLead, te, 'PUT', project)).status, 200);
    const profile = (await req(pathToLead, ta)).data.data;
    for (const key of Object.keys(project)) assert.deepEqual(profile[key], project[key]);
    assert.equal((await req(pathToLead, te, 'PUT', { capacityTpd: -1 })).status, 400);
    assert.equal((await req(pathToLead, te, 'PUT', { priority: 'invalid' })).status, 400);
    const cleared = await req(pathToLead, te, 'PUT', { priority: null, feedstocks: [] });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.data.priority, null);
    assert.deepEqual(cleared.data.data.feedstocks, []);
    assert.equal(cleared.data.data.capacityTpd, 15);
    assert.equal(
      (await req(pathToLead, te, 'PUT', { phone: '+91 91234 56789', email: 'Demo@example.com' }))
        .status,
      200
    );
    for (const extra of [{ phone: '9123456789' }, { email: 'DEMO@example.com' }]) {
      assert.equal(
        (
          await req('/lead', ta, 'POST', {
            leadName: 'Duplicate',
            status: 'not_interested',
            ...extra,
          })
        ).status,
        409
      );
      assert.equal((await req('/lead/' + lb._id, ta, 'PUT', extra)).status, 409);
    }
    assert.equal((await req(pathToLead, te, 'PUT', { status: 'lost' })).status, 400);
    for (const status of ['meeting', 'assessment', 'proposal', 'negotiation', 'lost']) {
      const moved = await req(pathToLead, te, 'PUT', { status, lostReason: 'No budget' });
      assert.equal(moved.status, 200);
      assert.equal(moved.data.data.stageHistory.at(-1).to, status);
    }
    assert.equal((await req('/lead/export', te, 'POST', { leadIds: [la._id] })).status, 403);
    const exported = await fetch(base + '/lead/export', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ta, 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadIds: [la._id] }),
    });
    assert.equal(exported.status, 200);
    const excel = require('xlsx');
    const sheet = excel.read(Buffer.from(await exported.arrayBuffer())).Sheets.Leads;
    const records = excel.utils.sheet_to_json(sheet);
    assert.equal(records.length, 1);
    assert.equal(records[0].Phone, '+91 91234 56789');
    assert.equal(records[0]['Project value (INR)'], 123456);
    assert.doesNotMatch(excel.utils.sheet_to_csv(sheet), /source|company|campaign|DPR|,ad name/i);
    assert.equal(
      (await req(pathToLead, te, 'PUT', { status: 'won', previousStage: 'meeting' })).status,
      409
    );
    assert.equal((await req('/lead/dashboard', ta)).data.data.counts.lost, 1);
    const edited = await req(`/lead/${la._id}`, te, 'PUT', {
      status: 'contacted',
      assignedUser: b._id,
      createdBy: b._id,
    });
    assert.equal(String(edited.data.data.assignedUser), a._id);
    for (const [url, method] of [
      [`/lead/${la._id}`, 'DELETE'],
      ['/lead/import', 'POST'],
      ['/api/employees', 'GET'],
      ['/api/employees', 'POST'],
      [`/api/admin/password-update/${admin._id}`, 'PATCH'],
      ['/api/invoice/list', 'GET'],
      ['/api/setting/create', 'POST'],
      ['/download/invoice/invoice-test.pdf', 'GET'],
      ['/public/download/invoice/invoice-test.pdf', 'GET'],
      ['/lead/assign', 'POST'],
    ])
      assert.equal(
        (await req(url, te, method, method === 'GET' ? undefined : {})).status,
        403,
        url
      );
    assert.equal((await req('/lead/import', null, 'POST')).status, 401);
    assert.equal((await req('/lead/import', ta, 'POST')).status, 400);
    assert.equal(
      (await req('/lead/assign', ta, 'POST', { employeeId: a._id, leadIds: [la._id, id()] }))
        .status,
      404
    );
    assert.equal(
      (await req('/lead/assign', ta, 'POST', { employeeId: b._id, leadIds: [la._id, lb._id] }))
        .status,
      200
    );
    assert.equal((await req('/lead', te)).data.data.length, 0);
    assert.equal((await req('/lead', tb)).data.data.length, 2);
    const moved = (await req(`/lead/${la._id}`, tb)).data.data;
    assert.equal(moved.updates[0].message, 'keep note');
    assert.equal(moved.followUps[0].message, 'keep follow-up');
    assert.equal((await req('/lead/dashboard', tb)).data.data.counts.total, 2);
    assert.equal((await req('/lead/dashboard', ta)).data.data.team.length, 2);
    const oldId = id();
    leads.push({
      _id: oldId,
      leadName: 'old',
      assignedTo: 'Old Name',
      updates: [{ message: 'old note' }],
    });
    assert.equal((await req('/lead', tb)).data.data.length, 2);
    assert.equal(
      (await req('/api/employees/legacy-assignments', ta)).data.data[0].name,
      'Old Name'
    );
    assert.equal(
      (
        await req('/api/employees/link-legacy', ta, 'POST', {
          employeeId: a._id,
          legacyName: 'Old Name',
        })
      ).data.data.linked,
      1
    );
    assert.equal((await req(`/lead/${oldId}`, te)).data.data.updates[0].message, 'old note');
    const created = await req('/api/employees', ta, 'POST', {
      name: 'New Employee',
      email: 'new@example.com',
      password: 'secure123',
    });
    assert.equal(created.status, 201);
    assert.equal(
      (
        await req('/api/employees', ta, 'POST', {
          name: 'duplicate',
          email: 'new@example.com',
          password: 'secure123',
        })
      ).status,
      400
    );
    const login = await req('/api/login', null, 'POST', {
      email: 'new@example.com',
      password: 'secure123',
    });
    assert.equal(login.status, 200);
    assert.equal(
      (
        await req(`/api/employees/${created.data.data._id}`, ta, 'PATCH', {
          password: 'changed123',
        })
      ).status,
      200
    );
    assert.equal((await req('/lead', login.data.result.token)).status, 401);
    assert.equal(
      (await req('/api/login', null, 'POST', { email: 'new@example.com', password: 'changed123' }))
        .status,
      200
    );
    assert.equal((await req('/lead', login.data.result.token)).status, 401); // New login must not revive old session.
    assert.equal(
      (
        await req('/api/employees', ta, 'POST', {
          name: 'Invalid',
          email: 'invalid@example.com',
          password: 'short',
        })
      ).status,
      400
    );
    assert.equal(
      (
        await req('/api/employees', ta, 'POST', {
          name: 'Escalate',
          email: 'escalate@example.com',
          password: 'secure123',
          role: 'owner',
        })
      ).status,
      400
    );
    assert.equal(
      (
        await req('/api/admin/profile/password', te, 'PATCH', {
          password: 'ownpass123',
          passwordCheck: 'ownpass123',
        })
      ).status,
      200
    );
    const ownLogin = await req('/api/login', null, 'POST', {
      email: a.email,
      password: 'ownpass123',
    });
    assert.equal(ownLogin.status, 200);
    assert.equal((await req('/lead', te)).status, 401);
    const xlsx = require('xlsx'),
      workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      workbook,
      xlsx.utils.json_to_sheet([
        {
          Name: 'Imported lead',
          'Service Type': 'Biogas',
          'Assigned To': a.email,
          Status: 'not_interested',
          Notes: 'Imported note',
          Phone: '8111122222',
        },
        { Name: 'Duplicate import', Phone: '+91 8111122222' },
        { Name: 'Existing', Email: 'demo@EXAMPLE.COM' },
      ]),
      'Leads'
    );
    const form = new FormData();
    form.append(
      'file',
      new Blob([xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' })]),
      'leads.xlsx'
    );
    const upload = await fetch(base + '/lead/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ta}` },
      body: form,
    });
    const uploaded = await upload.json();
    assert.equal(upload.status, 200, JSON.stringify(uploaded));
    assert.equal(uploaded.result.imported, 1);
    assert.equal(uploaded.result.duplicates, 2);
    const imported = (await req('/lead', ownLogin.data.result.token)).data.data.find(
      (x) => x.leadName === 'Imported lead'
    );
    assert.equal(imported.status, 'not_interested');
    assert.equal(imported.updates[0].message, 'Imported note');
    const syncUrl = base + '/integrations/google-sheets/sync';
    const syncRecord = {
      sourceKey: 'cbg-sheet:123:row-1',
      sourceSpreadsheetId: 'cbg-sheet',
      sourceSheetName: 'cbg',
      sourceRowId: 'row-1',
      sourceLabel: 'CBG Lead Ads',
      defaultServiceType: 'Biogas',
      sourceUpdatedAt: '2026-12-09T10:00:00.000Z',
      raw: {
        Name: 'Sheet Lead',
        Email: 'sheet@example.com',
        Phone: '9876543210',
        Message: 'Initial CBG enquiry',
        Source: 'Meta Lead Ads',
      },
    };
    const noToken = await fetch(syncUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: [syncRecord] }),
    });
    assert.equal(noToken.status, 401);
    const firstSyncResponse = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CRM-Sync-Token': process.env.GOOGLE_SHEETS_SYNC_TOKEN,
      },
      body: JSON.stringify({ records: [syncRecord] }),
    });
    const firstSync = await firstSyncResponse.json();
    assert.equal(firstSyncResponse.status, 200);
    assert.equal(firstSync.data.created, 1);
    const sheetLead = leads.find((x) => x.sourceKey === syncRecord.sourceKey);
    assert.equal(sheetLead.serviceType, 'Biogas');
    assert.equal(sheetLead.status, 'new');
    sheetLead.status = 'qualified';
    sheetLead.assignedUser = b._id;
    sheetLead.assignedTo = 'User 2';
    sheetLead.followUps = [
      { date: new Date('2026-12-10T10:00:00.000Z'), message: 'Call client', status: 'pending' },
    ];
    sheetLead.updates = [{ message: 'CRM internal note' }];
    const changedSyncRecord = {
      ...syncRecord,
      sourceUpdatedAt: '2026-12-09T11:00:00.000Z',
      raw: { ...syncRecord.raw, Name: 'Updated Sheet Lead', Message: 'Updated CBG enquiry' },
    };
    const secondSyncResponse = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CRM-Sync-Token': process.env.GOOGLE_SHEETS_SYNC_TOKEN,
      },
      body: JSON.stringify({ records: [changedSyncRecord] }),
    });
    const secondSync = await secondSyncResponse.json();
    assert.equal(secondSyncResponse.status, 200);
    assert.equal(secondSync.data.updated, 1);
    assert.equal(leads.filter((x) => x.sourceKey === syncRecord.sourceKey).length, 1);
    assert.equal(sheetLead.leadName, 'Updated Sheet Lead');
    assert.equal(sheetLead.message, 'Updated CBG enquiry');
    assert.equal(sheetLead.status, 'qualified');
    assert.equal(String(sheetLead.assignedUser), b._id);
    assert.equal(sheetLead.assignedTo, 'User 2');
    assert.equal(sheetLead.followUps[0].message, 'Call client');
    assert.equal(sheetLead.updates[0].message, 'CRM internal note');
    assert.equal(
      (await req(`/api/employees/${b._id}`, ta, 'PATCH', { enabled: false })).status,
      200
    );
    assert.equal((await req('/lead', tb)).status, 401);
    assert.equal(
      (await req('/api/login', null, 'POST', { email: b.email, password: 'password123' })).status,
      409
    );
    assert.equal(
      (await req(`/lead/${la._id}`, ta, 'PUT', { status: 'won', assignedUser: b._id })).status,
      200
    );
    assert.equal(
      (await req('/lead/assign', ta, 'POST', { employeeId: b._id, leadIds: [oldId] })).status,
      400
    );
    assert.equal(leads.length, 5);
    const savedPhone = leads[1].phone;
    leads[1].phone = leads[0].phone;
    assert.ok((await req('/lead', ta)).data.duplicateIds.includes(leads[0]._id));
    leads[1].phone = savedPhone;
    const remove = (token, leadIds) => req('/lead/bulk-delete', token, 'POST', { leadIds });
    const selected = leads.slice(0, 2).map((row) => row._id);
    const remaining = leads.slice(2).map((row) => row._id);
    assert.equal((await remove(null, selected)).status, 401);
    assert.equal((await remove(ownLogin.data.result.token, selected)).status, 403);
    for (const invalid of [[], null, [selected[0], 'bad'], Array(501).fill(selected[0])]) {
      assert.equal((await remove(ta, invalid)).status, 400);
    }
    assert.equal((await remove(ta, [selected[0], id()])).status, 409);
    assert.equal(leads.length, 5);
    admin.role = 'admin';
    assert.equal((await remove(ta, [...selected, selected[0]])).data.deletedCount, 2);
    assert.deepEqual(
      leads.map((row) => row._id),
      remaining
    );
  } finally {
    await new Promise((r) => server.close(r));
  }
});
