/**
 * Compliance Mate CRM - Google Sheets synchronisation.
 *
 * Configure these Script Properties before running setupSyncTrigger():
 *   CRM_SYNC_URL          https://YOUR-CRM-HOST/crm/backend/integrations/google-sheets/sync
 *   CRM_SYNC_TOKEN        Same 32+ character token as backend GOOGLE_SHEETS_SYNC_TOKEN
 *   CBG_SHEET_ID          Spreadsheet ID for "Compliance Mate – CBG Leads"
 *   RESTAURANT_SHEET_ID   Spreadsheet ID for "Compliance Mate – Restaurant & Café Leads"
 */
const WEBSITE_LEADS_SPREADSHEET_ID = '1BNz2TAzfu72-bmQSYxsw56-pQ_8m9vVEQbwRb_UFCpQ';
const SYNC_ID_HEADER = 'CRM Sync ID';
const SYNC_HASH_HEADER = 'CRM Sync Hash';
const BATCH_SIZE = 100;

function getSources_() {
  const properties = PropertiesService.getScriptProperties();
  return [
    {
      label: 'Website Leads',
      spreadsheetId: WEBSITE_LEADS_SPREADSHEET_ID,
      sheetName: 'Leads',
      defaultServiceType: '',
      isMetaSource: false,
    },
    {
      label: 'CBG Lead Ads',
      spreadsheetId: properties.getProperty('CBG_SHEET_ID') || '',
      sheetName: 'cbg',
      defaultServiceType: 'Biogas',
      isMetaSource: true,
    },
    {
      label: 'Restaurant & Cafe Lead Ads',
      spreadsheetId: properties.getProperty('RESTAURANT_SHEET_ID') || '',
      sheetName: 'restaurant',
      defaultServiceType: 'Restaurant & Cafe Setup',
      isMetaSource: true,
    },
  ];
}

function setupSyncTrigger() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('CRM_SYNC_URL') || !properties.getProperty('CRM_SYNC_TOKEN')) {
    throw new Error('Set CRM_SYNC_URL and CRM_SYNC_TOKEN in Project Settings > Script Properties first.');
  }

  ScriptApp.getProjectTriggers().forEach(trigger => {
    if (trigger.getHandlerFunction() === 'syncAllSheets') ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('syncAllSheets').timeBased().everyMinutes(5).create();
  syncAllSheets();
}

function syncAllSheets() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log('A previous Google Sheets sync is still running; this run was skipped.');
    return;
  }

  try {
    const totals = { sources: 0, created: 0, updated: 0, failed: 0, skipped: 0 };
    getSources_().forEach(source => {
      if (!source.spreadsheetId || source.spreadsheetId.indexOf('PASTE_') === 0) {
        console.log('Skipped source until its spreadsheet ID is configured: ' + source.label);
        totals.skipped++;
        return;
      }
      try {
        const result = syncOneSheet_(source);
        totals.sources++;
        totals.created += result.created;
        totals.updated += result.updated;
        totals.failed += result.failed;
        console.log(source.label + ': ' + JSON.stringify(result));
      } catch (error) {
        totals.failed++;
        console.error(source.label + ' sync failed: ' + error.message);
      }
    });
    console.log('Google Sheets sync totals: ' + JSON.stringify(totals));
  } finally {
    lock.releaseLock();
  }
}

function syncOneSheet_(source) {
  const properties = PropertiesService.getScriptProperties();
  const endpoint = properties.getProperty('CRM_SYNC_URL');
  const token = properties.getProperty('CRM_SYNC_TOKEN');
  if (!endpoint || !token) throw new Error('CRM_SYNC_URL or CRM_SYNC_TOKEN is missing from Script Properties.');

  const spreadsheet = SpreadsheetApp.openById(source.spreadsheetId);
  const sheet = spreadsheet.getSheetByName(source.sheetName);
  if (!sheet) throw new Error('Tab "' + source.sheetName + '" was not found in ' + source.label + '.');

  let lastRow = sheet.getLastRow();
  let lastColumn = sheet.getLastColumn();
  if (lastRow < 1 || lastColumn < 1) throw new Error('The sheet is empty or has no header row.');

  let headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(value => String(value || '').trim());
  let syncIdCol = headers.indexOf(SYNC_ID_HEADER) + 1;
  let syncHashCol = headers.indexOf(SYNC_HASH_HEADER) + 1;

  if (!syncIdCol) {
    syncIdCol = ++lastColumn;
    sheet.getRange(1, syncIdCol).setValue(SYNC_ID_HEADER);
    headers.push(SYNC_ID_HEADER);
  }
  if (!syncHashCol) {
    syncHashCol = ++lastColumn;
    sheet.getRange(1, syncHashCol).setValue(SYNC_HASH_HEADER);
    headers.push(SYNC_HASH_HEADER);
  }
  try {
    sheet.hideColumns(syncIdCol);
    sheet.hideColumns(syncHashCol);
  } catch (ignored) {
    // Hiding the technical columns is cosmetic; syncing does not depend on it.
  }

  lastRow = sheet.getLastRow();
  const rowCount = Math.max(0, lastRow - 1);
  if (!rowCount) return { created: 0, updated: 0, failed: 0, rowsChecked: 0 };

  const values = sheet.getRange(1, 1, lastRow, Math.max(lastColumn, sheet.getLastColumn())).getValues();
  headers = values[0].map(value => String(value || '').trim());
  syncIdCol = headers.indexOf(SYNC_ID_HEADER) + 1;
  syncHashCol = headers.indexOf(SYNC_HASH_HEADER) + 1;

  const idValues = [];
  const hashValues = [];
  const pending = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    let syncId = String(row[syncIdCol - 1] || '').trim();
    let oldHash = String(row[syncHashCol - 1] || '').trim();
    const hasData = row.some((value, index) => index !== syncIdCol - 1 && index !== syncHashCol - 1 && value !== '' && value !== null);
    if (!hasData) {
      idValues.push([syncId]);
      hashValues.push([oldHash]);
      continue;
    }
    if (!syncId) syncId = Utilities.getUuid();

    const raw = {};
    headers.forEach((header, index) => {
      if (header && header !== SYNC_ID_HEADER && header !== SYNC_HASH_HEADER) raw[header] = row[index] instanceof Date ? row[index].toISOString() : row[index];
    });
    const hash = sha256_(JSON.stringify(raw));
    idValues.push([syncId]);
    hashValues.push([oldHash]);

    if (hash !== oldHash) {
      const sourceKey = source.spreadsheetId + ':' + sheet.getSheetId() + ':' + syncId;
      pending.push({
        rowOffset: i - 1,
        hash: hash,
        payload: {
          sourceKey: sourceKey,
          sourceSpreadsheetId: source.spreadsheetId,
          sourceSheetName: sheet.getName(),
          sourceRowId: syncId,
          sourceLabel: source.label,
          sourceUpdatedAt: new Date().toISOString(),
          defaultServiceType: source.defaultServiceType,
          metaLeadId: source.isMetaSource ? findMetaLeadId_(raw) : '',
          raw: raw,
        },
      });
    }
  }

  // Persist row IDs before network calls. If a request times out, the next run
  // reuses the same source keys and cannot create duplicate CRM records.
  sheet.getRange(2, syncIdCol, rowCount, 1).setValues(idValues);

  const summary = { created: 0, updated: 0, failed: 0, rowsChecked: rowCount, rowsChanged: pending.length };
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    const batch = pending.slice(start, start + BATCH_SIZE);
    const response = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-CRM-Sync-Token': token },
      payload: JSON.stringify({ source: 'google_sheets', records: batch.map(item => item.payload) }),
      muteHttpExceptions: true,
    });
    const status = response.getResponseCode();
    let body;
    try {
      body = JSON.parse(response.getContentText() || '{}');
    } catch (error) {
      throw new Error('CRM returned non-JSON response (HTTP ' + status + ').');
    }
    if (status < 200 || status >= 300 || !body.data) {
      throw new Error('CRM sync endpoint returned HTTP ' + status + ': ' + (body.message || response.getContentText()).slice(0, 500));
    }

    summary.created += Number(body.data.created || 0);
    summary.updated += Number(body.data.updated || 0);
    summary.failed += Number(body.data.failed || 0);
    const synced = new Set(body.data.syncedSourceKeys || []);
    batch.forEach(item => {
      if (synced.has(item.payload.sourceKey)) hashValues[item.rowOffset] = [item.hash];
    });
    if (body.data.errors && body.data.errors.length) console.error(source.label + ' row errors: ' + JSON.stringify(body.data.errors));
  }

  sheet.getRange(2, syncIdCol, rowCount, 1).setValues(idValues);
  sheet.getRange(2, syncHashCol, rowCount, 1).setValues(hashValues);
  return summary;
}

function findMetaLeadId_(raw) {
  const keys = Object.keys(raw || {});
  const preferred = ['meta lead id', 'meta_lead_id', 'lead id', 'lead_id', 'leadgen id', 'leadgen_id', 'id'];
  for (const wanted of preferred) {
    const match = keys.find(key => normalizeHeader_(key) === normalizeHeader_(wanted));
    if (match && raw[match] !== null && raw[match] !== undefined && String(raw[match]).trim()) return String(raw[match]).trim();
  }
  return '';
}

function normalizeHeader_(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sha256_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(byte => ('0' + (byte & 255).toString(16)).slice(-2)).join('');
}
