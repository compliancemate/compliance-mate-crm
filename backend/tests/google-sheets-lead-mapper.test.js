const test = require('node:test');
const assert = require('node:assert/strict');
const { mapSheetRecord, normalizeHeader, resolveServiceType } = require('../src/controllers/integrations/googleSheetsLeadMapper');

test('normalizes spreadsheet column headers consistently', () => {
  assert.equal(normalizeHeader('Date & Time'), 'datetime');
  assert.equal(normalizeHeader('phone_number'), 'phonenumber');
});

test('maps the existing website Leads tab into CRM-owned source fields', () => {
  const mapped = mapSheetRecord({
    sourceKey: 'spreadsheet:tab:row-1',
    sourceSpreadsheetId: 'spreadsheet',
    sourceSheetName: 'Leads',
    sourceRowId: 'row-1',
    sourceLabel: 'Website Leads',
    sourceUpdatedAt: '2026-12-09T10:00:00.000Z',
    raw: {
      'Date & Time': '2026-12-09T09:00:00.000Z',
      Name: 'Aarav Sharma',
      Email: 'AARAV@example.com',
      Phone: '+91 98765 43210',
      Message: 'Need a 6 TPD CBG plant.',
      Service: 'CBG Plant Setup',
      Source: 'Website Form',
      'Page URL': 'https://compliancemate.co.in/cbg-plant-setup',
      Status: 'qualified',
    },
  });

  assert.equal(mapped.leadName, 'Aarav Sharma');
  assert.equal(mapped.email, 'aarav@example.com');
  assert.equal(mapped.phone, '+91 98765 43210');
  assert.equal(mapped.message, 'Need a 6 TPD CBG plant.');
  assert.equal(mapped.serviceType, 'Biogas');
  assert.equal(mapped.source, 'Website Form');
  assert.equal(mapped.pageUrl, 'https://compliancemate.co.in/cbg-plant-setup');
  assert.equal(mapped.submittedAt.toISOString(), '2026-12-09T09:00:00.000Z');
  assert.equal(Object.hasOwn(mapped, 'status'), false, 'sheet status must not overwrite CRM status');
});

test('maps Meta export headers and defaults CBG / restaurant lead categories', () => {
  const cbg = mapSheetRecord({
    sourceKey: 'cbg:row-1', sourceSpreadsheetId: 'cbg', sourceSheetName: 'cbg', sourceRowId: 'row-1',
    sourceLabel: 'CBG Lead Ads', defaultServiceType: 'Biogas', metaLeadId: '123456789',
    raw: { full_name: 'Fatima Khan', email: 'fatima@example.com', phone_number: '9999999999', id: '123456789', created_time: '2026-12-08T11:00:00+0000' },
  });
  const restaurant = resolveServiceType('', 'Restaurant & Cafe Setup');
  assert.equal(cbg.leadName, 'Fatima Khan');
  assert.equal(cbg.metaLeadId, '123456789');
  assert.equal(cbg.serviceType, 'Biogas');
  assert.equal(restaurant.serviceType, 'Restaurant & Cafe Setup');
});
