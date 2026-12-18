/**
 * Compliance Mate CRM - Google Sheets synchronisation.
 *
 * Configure these Script Properties before running setupSyncTrigger():
 *   CRM_SYNC_URL          https://YOUR-CRM-HOST/crm/backend/integrations/google-sheets/sync
 *   CRM_SYNC_TOKEN        Same 32+ character token as backend GOOGLE_SHEETS_SYNC_TOKEN
 *   WEBSITE_SHEET_ID      Spreadsheet ID for the Leads tab
 *   CBG_SHEET_ID          Spreadsheet ID for "Compliance Mate – CBG Leads"
 *   RESTAURANT_SHEET_ID   Spreadsheet ID for "Compliance Mate – Restaurant & Café Leads"
 */
const WEBSITE_LEADS_SPREADSHEET_ID = ''; // Set WEBSITE_SHEET_ID in Script Properties.
const SYNC_ID_HEADER = 'CRM Sync ID';
const SYNC_HASH_HEADER = 'CRM Sync Hash';
const BATCH_SIZE = 100;

function getSources_() {
  const properties = PropertiesService.getScriptProperties();
  const sources = [
    {
      label: 'Website Leads',
      spreadsheetId: properties.getProperty('WEBSITE_SHEET_ID') || WEBSITE_LEADS_SPREADSHEET_ID,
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
  const extra = (properties.getProperty('EXTRA_SHEET_IDS') || '').split(/[,\s]+/);
  const ids = new Set(sources.map(s => s.spreadsheetId).concat(extra).filter(Boolean));
  for (const spreadsheetId of ids) {
    try {
      const book = SpreadsheetApp.openById(spreadsheetId);
      for (const sheet of book.getSheets()) {
        const sheetName = sheet.getName();
        const match = /^CRM\s*-\s*(.+)$/i.exec(sheetName);
        if (!match || !match[1].trim()) continue;
        sources.push({ spreadsheetId, sheetName, label: sheetName,
          defaultServiceType: match[1].trim(), isMetaSource: /^Meta\b/i.test(match[1]),
          discovered: true });
      }
    } catch (error) {
      sources.push({ discoveryError: true, label: 'Workbook ending ' + spreadsheetId.slice(-5), spreadsheetId });
    }
  }
  return sources;
}

function checkSyncSetup() {
  const count = ScriptApp.getProjectTriggers().filter(t =>
    t.getHandlerFunction() === 'syncAllSheets' && t.getEventType() === ScriptApp.EventType.CLOCK).length;
  console.log('Clock triggers for this account: ' + count);
  for (const source of getSources_()) {
    if (!source.spreadsheetId) continue;
    const found = !source.discoveryError && SpreadsheetApp.openById(source.spreadsheetId).getSheetByName(source.sheetName);
    console.log(source.label + ': ' + (found ? 'found' : 'missing or inaccessible'));
  }
  validateConfig_();
}

function validateConfig_() {
  const p = PropertiesService.getScriptProperties();
  if (!/^https:\/\/[^/]+\/crm\/backend\/integrations\/google-sheets\/sync\/?$/.test(p.getProperty('CRM_SYNC_URL') || '') ||
      (p.getProperty('CRM_SYNC_TOKEN') || '').length < 32) {
    throw new Error('Check full HTTPS CRM_SYNC_URL and CRM_SYNC_TOKEN (32+ characters).');
  }
}

function setupSyncTrigger() {
  validateConfig_();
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
    validateConfig_();
    const totals = { sources: 0, created: 0, updated: 0, failed: 0, skipped: 0 };
    getSources_().forEach(source => {
      if (!source.spreadsheetId || source.spreadsheetId.indexOf('PASTE_') === 0) {
        console.log('Skipped source until its spreadsheet ID is configured: ' + source.label);
        totals.skipped++;
        return;
      }
      try {
        if (source.discoveryError) throw new Error("Cannot list tabs. Check workbook ID and access.");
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
    SpreadsheetApp.flush();
    if (totals.failed) throw new Error('Sync incomplete. Check execution log. Pending rows retry next run.');
    return totals;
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
  if (source.discovered && !headers.some(h => /^(leadname|name|fullname|contactname|customername|firstname|first|lastname|last)$/.test(normalizeHeader_(h)))) {
    throw new Error('Add a Name or Full Name header before syncing.');
  }
  const missing = [SYNC_ID_HEADER, SYNC_HASH_HEADER].filter(h => !headers.includes(h)).length;
  const capacity = sheet.getMaxColumns();
  if (lastColumn + missing > capacity) sheet.insertColumnsAfter(capacity, lastColumn + missing - capacity);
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
  if (missing) try {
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

  // Legacy Meta exports have data before the headings or duplicate headings.
  // Read these positions only when the known export layout is detected.
  const legacyRestaurant = source.sheetName === 'restaurant' && /^l:\d+$/.test(headers[0]);
  const legacyCbg = source.sheetName === 'cbg' && headers[0] === 'Lead ID' && headers[13] === 'Name';
  const isHeader = row => row[0] === 'id' && row[13] === 'full_name' && row[14] === 'phone_number';
  if (legacyRestaurant && !values.some(isHeader)) throw new Error('Check restaurant export headings.');
  const idValues = [];
  const hashValues = [];
  const pending = [];
  const seen = new Set();
  let metadataChanged = false;

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    let syncId = String(row[syncIdCol - 1] || '').trim();
    let oldHash = String(row[syncHashCol - 1] || '').trim();
    if (syncId && seen.has(syncId)) throw new Error('Repeated CRM Sync ID at row ' + (i+1) + '. Check copied rows before retrying.');
    if (syncId) seen.add(syncId);
    const hasData = row.some((value, index) => index !== syncIdCol - 1 && index !== syncHashCol - 1 && value !== '' && value !== null);
    const remarkOnly = (legacyRestaurant || legacyCbg) && !row.slice(0,16).some(Boolean) &&
      !row.slice(19).some((v,j) => ![syncIdCol,syncHashCol].includes(j+20) && v);
    if (!hasData || remarkOnly || (source.isMetaSource && isHeader(row))) {
      idValues.push([syncId]);
      hashValues.push([oldHash]);
      continue;
    }
    if (!syncId) {
      syncId = Utilities.getUuid();
      oldHash = '';
      metadataChanged = true;
    }

    let raw = {};
    headers.forEach((header, index) => {
      if (header && header !== SYNC_ID_HEADER && header !== SYNC_HASH_HEADER) raw[header] = row[index] instanceof Date ? row[index].toISOString() : row[index];
    });
    // Keep the old CBG hash to avoid replaying already acknowledged rows.
    const legacyHash = legacyCbg ? sha256_(JSON.stringify(raw)) : '';
    if (legacyRestaurant || legacyCbg) raw = metaFields_(row);
    const hash = sha256_(JSON.stringify(raw));
    if (legacyCbg && oldHash && legacyHash === oldHash && hash !== oldHash) {
      // Adopt the new fingerprint without posting a historical record.
      oldHash = hash;
      metadataChanged = true;
    }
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
          metaLeadId: source.isMetaSource ? findMetaLeadId_(raw).replace(/^l:(?=\d+$)/, '') : '',
          raw: raw,
        },
      });
    }
  }

  // Persist row IDs before network calls. If a request times out, the next run
  // reuses the same source keys and cannot create duplicate CRM records.


  if (metadataChanged) {
    const before = sheet.getRange(2, syncIdCol, rowCount, 1).getValues();
    if (before.some((r, j) => r[0] !== values[j+1][syncIdCol-1])) {
      throw new Error('Sheet order changed. Retrying next run.');
    }
    sheet.getRange(2, syncIdCol, rowCount, 1).setValues(idValues);
    sheet.getRange(2, syncHashCol, rowCount, 1).setValues(hashValues);
    SpreadsheetApp.flush();
  }
  const summary = { created: 0, updated: 0, failed: 0, rowsChecked: rowCount, rowsChanged: pending.length };
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    const batch = pending.slice(start, start + BATCH_SIZE);
    const body = { data: postRecords_(endpoint, token, batch.map(item => item.payload)) };
    summary.created += Number(body.data.created || 0);
    summary.updated += Number(body.data.updated || 0);
    const synced = new Set(body.data.syncedSourceKeys || []);
    const first = batch[0].rowOffset;
    const span = batch[batch.length - 1].rowOffset - first + 1;
    const current = sheet.getRange(first + 2, syncIdCol, span, 1).getValues();
    if (current.some((row, j) => String(row[0] || '').trim() !== idValues[first+j][0])) {
      throw new Error('Rows moved during sync. Retrying next run.');
    }
    batch.forEach(item => {
      if (synced.has(item.payload.sourceKey)) hashValues[item.rowOffset] = [item.hash];
      else {
        summary.failed++;
        console.error(source.label + ': row ' + (item.rowOffset + 2) + ' unacknowledged. Check name and field formats.');
      }
    });
    sheet.getRange(first + 2, syncHashCol, span, 1).setValues(hashValues.slice(first, first + span));
    SpreadsheetApp.flush();
  }

  // Row 1 contains both a lead and the technical headings. Keep its
  // acknowledgement outside the sheet so no original cell is overwritten.
  if (legacyRestaurant) {
    const raw = metaFields_(values[0]);
    const id = raw.id.replace(/^l:/, '');
    const key = source.spreadsheetId + ':' + sheet.getSheetId() + ':meta-' + id;
    const marker = 'FIRST_ROW_' + sha256_(key);
    const hash = sha256_(JSON.stringify(raw));
    if (properties.getProperty(marker) !== hash) {
      const record = { sourceKey:key, sourceSpreadsheetId:source.spreadsheetId,
        sourceSheetName:sheet.getName(), sourceRowId:'meta-' + id, sourceLabel:source.label,
        defaultServiceType:source.defaultServiceType, metaLeadId:id, sourceUpdatedAt:new Date().toISOString(), raw };
      const result = postRecords_(endpoint, token, [record]);
      if (!(result.syncedSourceKeys || []).includes(key)) throw new Error('Restaurant row 1 not acknowledged.');
      properties.setProperty(marker, hash);
      summary.created += result.created || 0;
      summary.updated += result.updated || 0;
      summary.rowsChanged++;
    }
    summary.rowsChecked++;
  }

  return summary;
}

function metaFields_(row) {
  
  return { id:String(row[0] || '').trim(), created_time:row[1], platform:row[11],
    email:row[12], full_name:row[13], phone_number:String(row[14] || '').replace(/^p:/i,'') };
}

function postRecords_(endpoint, token, records) {
    const response = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-CRM-Sync-Token': token },
      payload: JSON.stringify({ source: 'google_sheets', records: records }),
      followRedirects: false,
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
      throw new Error('CRM sync endpoint returned HTTP ' + status);
    }

    return body.data;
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


function testUrlFetchAuthorization() {
  const response = UrlFetchApp.fetch("https://www.google.com");
  Logger.log("UrlFetch permission OK. HTTP " + response.getResponseCode());
}

