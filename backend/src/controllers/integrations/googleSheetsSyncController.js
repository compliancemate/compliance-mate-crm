const { insert } = require('../../services/leadAllocation');
const { duplicate, contacts } = require('../erpControllers/leadTools');
const crypto = require('crypto');
const Lead = require('../../models/erpModels/Lead');
const { mapSheetRecord } = require('./googleSheetsLeadMapper');

function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function authenticateSync(req, res, next) {
  const expected = process.env.GOOGLE_SHEETS_SYNC_TOKEN;
  if (!expected || expected.length < 32) {
    return res
      .status(503)
      .json({ success: false, message: 'Google Sheets sync is not configured on this CRM.' });
  }
  if (!tokenMatches(req.get('x-crm-sync-token') || '', expected)) {
    return res.status(401).json({ success: false, message: 'Invalid sync token.' });
  }
  return next();
}

async function upsertRecord(record) {
  const sourceKey = typeof record?.sourceKey === 'string' ? record.sourceKey.trim() : '';
  if (!sourceKey || sourceKey.length > 512) throw new Error('A valid sourceKey is required.');
  if (!record.sourceSpreadsheetId || !record.sourceSheetName || !record.sourceRowId) {
    throw new Error('Spreadsheet ID, tab name and row ID are required.');
  }

  const mapped = mapSheetRecord(record);
  if (!mapped.leadName) throw new Error('Lead name is missing.');

  // Prefer the stable sheet-row identity; fall back to Meta's immutable lead ID
  // so an existing Meta webhook lead is linked rather than duplicated.
  let existing = await Lead.findOne({ sourceKey });
  if (!existing && mapped.metaLeadId)
    existing = await Lead.findOne({ metaLeadId: mapped.metaLeadId });

  const sourceFields = {
    leadName: mapped.leadName,
    email: mapped.email,
    phone: mapped.phone,
    message: mapped.message,
    pageUrl: mapped.pageUrl,
    submittedAt: mapped.submittedAt,
    source: mapped.source,
    serviceType: mapped.serviceType,
    otherServiceType: mapped.otherServiceType || '',
    sourceKey: mapped.sourceKey,
    sourceSpreadsheetId: mapped.sourceSpreadsheetId,
    sourceSheetName: mapped.sourceSheetName,
    sourceRowId: mapped.sourceRowId,
    sourceUpdatedAt: mapped.sourceUpdatedAt,
  };
  if (mapped.metaLeadId) sourceFields.metaLeadId = mapped.metaLeadId;

  if (existing) {
    if (!sourceFields.phone) sourceFields.phone = existing.phone || '';
    if (!sourceFields.email) sourceFields.email = existing.email || '';
    if (await duplicate(sourceFields, existing)) return 'duplicates';
    const keys = contacts(sourceFields);
    if (keys.length && JSON.stringify(keys) !== JSON.stringify(contacts(existing)))
      sourceFields.contactKeys = keys;
    try {
      await Lead.updateOne({ _id: existing._id }, { $set: sourceFields });
    } catch (e) {
      if (e.code === 11000) return 'duplicates';
      throw e;
    }
    return 'updated';
  }

  const created = await insert(
    {
      ...sourceFields,
      status: 'new',
      assignedUser: null,
      assignedTo: '',
      followUps: [],
      updates: [],
    },
    'sheet'
  );
  return created ? 'created' : 'duplicates';
}

async function sync(req, res) {
  const records = req.body?.records;
  if (!Array.isArray(records) || records.length < 1 || records.length > 100) {
    return res
      .status(400)
      .json({ success: false, message: 'Send between 1 and 100 records per request.' });
  }

  const result = {
    received: records.length,
    created: 0,
    duplicates: 0,
    updated: 0,
    failed: 0,
    syncedSourceKeys: [],
    errors: [],
  };
  for (const record of records) {
    try {
      const action = await upsertRecord(record);
      result[action] += 1;
      result.syncedSourceKeys.push(record.sourceKey);
    } catch (error) {
      result.failed += 1;
      result.errors.push({ sourceKey: String(record?.sourceKey || ''), message: error.message });
    }
  }

  return res.status(200).json({ success: result.failed === 0, data: result });
}

module.exports = { authenticateSync, sync, upsertRecord };
