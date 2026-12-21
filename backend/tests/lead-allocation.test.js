const test = require('node:test');
const assert = require('node:assert/strict');
const { wheel, checkPlan } = require('../src/services/leadAllocation');
const { contacts } = require('../src/controllers/erpControllers/leadTools');
const { groups } = require('../src/services/leadGroups');
const team = ['a', 'b', 'c'].map((id) => ({ id }));
test('one recipient, two equal recipients and three weighted recipients', () => {
  assert.deepEqual(wheel(checkPlan('equal', team.slice(0, 1), team)), ['a']);
  assert.deepEqual(wheel(checkPlan('equal', team.slice(0, 2), team)), ['a', 'b']);
  const cycle = wheel(
    checkPlan(
      'custom',
      team.map((u, i) => ({ ...u, weight: i ? 40 : 20 })),
      team
    )
  );
  assert.deepEqual(
    team.map((u) => cycle.filter((id) => id === u.id).length),
    [20, 40, 40]
  );
  assert.deepEqual(
    team.map((u) => cycle.slice(0, 5).filter((id) => id === u.id).length),
    [1, 2, 2]
  );
});
test('reject inactive employees, repeated accounts, zero and incomplete splits', () => {
  for (const rows of [
    [{ id: 'unknown', weight: 100 }],
    [
      { id: 'a', weight: 50 },
      { id: 'a', weight: 50 },
    ],
    [
      { id: 'a', weight: 100 },
      { id: 'b', weight: 0 },
    ],
    [{ id: 'b', weight: 99 }],
  ]) {
    assert.throws(() => checkPlan('custom', rows, team));
  }
});
test('India phone and email normalization ignores missing contacts', () => {
  for (const phone of ['09876543210', 'p:+91 98765-43210', '00919876543210', '9876543210'])
    assert.deepEqual(contacts({ phone }), ['p:9876543210']);
  assert.deepEqual(contacts({ email: '  New@Example.com ' }), ['e:new@example.com']);
  assert.deepEqual(contacts({ email: 'N/A', phone: '-' }), []);
});
test('one protected survivor, conflicting contacts and transitive matches', () => {
  const a = { _id: 'a', leadName: 'One', phone: '9876543210' };
  const b = { ...a, _id: 'b', email: 'one@example.org', hasFiles: true };
  const c = { _id: 'c', email: b.email, leadName: 'Two' };
  assert.equal(groups([a, b])[0].rows[0].id, 'b');
  assert.ok(groups([a, b, c])[0].blocked);
  assert.ok(groups([b, { ...a, status: 'won' }])[0].blocked);
  assert.ok(groups([a, { ...b, leadName: 'Other' }])[0].review);
  assert.equal(groups([a, { ...a, _id: 'c', phone: '1234567890' }]).length, 0);
});

test('Meta webhook shares phone deduplication and skips inactive recipients', async (t) => {
  const axios = require('axios');
  const crypto = require('node:crypto');
  const Lead = require('../src/models/erpModels/Lead');
  const Admin = require('../src/models/coreModels/Admin');
  const { Rule } = require('../src/services/leadAllocation');
  const { receiveWebhook } = require('../src/controllers/metaWebhook/metaWebhookController');
  const stored = [{ _id: 'old', phone: '9876543210' }];
  const env = ['META_PAGE_ACCESS_TOKEN', 'META_WEBHOOK_VERIFY_TOKEN', 'META_APP_SECRET'];
  for (const key of env) {
    const previous = process.env[key];
    process.env[key] = 'test-only';
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.mock.method(axios, 'get', async (url) => ({
    data: {
      field_data: [
        { name: 'phone_number', values: [url.endsWith('101') ? '+91 98765 43210' : '8123456789'] },
      ],
    },
  }));
  t.mock.method(Lead, 'exists', async () => false);
  t.mock.method(Lead, 'find', () => ({ select: async () => stored }));
  t.mock.method(Lead, 'create', async (data) => {
    stored.push({ ...data, _id: 'new' });
    return stored.at(-1);
  });
  t.mock.method(Lead, 'findOneAndUpdate', async (query, update) =>
    Object.assign(stored.at(-1), update.$set)
  );
  t.mock.method(Admin, 'find', () => ({
    select: () => ({ sort: async () => [{ _id: 'b', name: 'Active' }] }),
  }));
  const mock = t.mock.method(Rule, 'findOneAndUpdate', async () => ({
    cursor: 1,
    shares: [
      { id: 'a', weight: 80 },
      { id: 'b', weight: 20 },
    ],
  }));
  const body = {
    entry: [
      {
        changes: ['101', '102'].map((leadgen_id) => ({ field: 'leadgen', value: { leadgen_id } })),
      },
    ],
  };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature =
    'sha256=' + crypto.createHmac('sha256', 'test-only').update(rawBody).digest('hex');
  const result = await receiveWebhook(
    { body, rawBody, get: () => signature },
    { sendStatus: (x) => x }
  );
  assert.equal(result, 200);
  assert.equal(stored.length, 2);
  assert.equal(stored[1].metaLeadId, '102');
  assert.equal(stored[1].assignedUser, 'b');
  assert.equal(mock.mock.callCount(), 1);
});
