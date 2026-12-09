const HEADER_ALIASES = {
  leadName: ['leadname', 'name', 'fullname', 'contactname', 'customername'],
  firstName: ['firstname', 'first'],
  lastName: ['lastname', 'last'],
  email: ['email', 'emailaddress', 'e-mail'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'contactnumber', 'whatsappnumber'],
  service: ['service', 'servicetype', 'serviceinterestedin', 'interestedservice', 'product'],
  message: ['message', 'comments', 'comment', 'requirement', 'projectdetails', 'description', 'tellusmore', 'query'],
  source: ['source', 'leadsource', 'platform', 'leadplatform'],
  pageUrl: ['pageurl', 'landingpage', 'websiteurl', 'url'],
  submittedAt: ['dateandtime', 'datetime', 'submittedat', 'createdtime', 'createdat', 'timestamp', 'date'],
  metaLeadId: ['metaleadid', 'metalead_id', 'leadid', 'lead_id', 'leadgenid', 'leadgen_id'],
};

const normalizeHeader = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function findValue(row, aliases) {
  if (!row || typeof row !== 'object') return undefined;
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const match = entries.find(([key, value]) => normalizeHeader(key) === target && value !== null && value !== undefined && String(value).trim() !== '');
    if (match) return match[1];
  }
  return undefined;
}

function textValue(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

function parseDate(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : undefined;
}

function resolveServiceType(value, fallback) {
  const raw = textValue(value || fallback);
  const normalized = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normalized) return { serviceType: 'Other', otherServiceType: 'Not specified' };
  if (/restaurant|cafe|café|food outlet|cloud kitchen/.test(normalized)) return { serviceType: 'Restaurant & Cafe Setup' };
  if (/cbg|compressed biogas|biogas|bio gas|anaerobic digestion/.test(normalized)) return { serviceType: 'Biogas' };
  if (/lithium|battery/.test(normalized)) return { serviceType: 'Lithium Recycling' };
  if (/plastic/.test(normalized)) return { serviceType: 'Plastic Recycling' };
  if (/e waste|electronic waste/.test(normalized)) return { serviceType: 'E-waste Recycling' };
  if (/used oil|waste oil/.test(normalized)) return { serviceType: 'Used Oil Recycling' };
  if (/tyre|tire/.test(normalized)) return { serviceType: 'Tyre Recycling' };
  if (/rvsf|vehicle scrapp/.test(normalized)) return { serviceType: 'RVSF' };
  if (/epr/.test(normalized)) return { serviceType: 'EPR Compliance' };
  if (/licen[cs]|environmental approval|pollution control|pcb/.test(normalized)) return { serviceType: 'Environmental Licensing' };
  if (/digital marketing|marketing/.test(normalized)) return { serviceType: 'Digital Marketing' };
  const known = [
    'Lithium Recycling', 'Tyre Recycling', 'Biogas', 'Plastic Recycling', 'E-waste Recycling',
    'RVSF', 'Used Oil Recycling', 'EPR Compliance', 'Environmental Licensing',
    'Digital Marketing', 'Restaurant & Cafe Setup', 'Licence', 'Other'
  ];
  const exact = known.find(item => item.toLowerCase() === raw.toLowerCase());
  return exact ? { serviceType: exact } : { serviceType: 'Other', otherServiceType: raw };
}

function mapSheetRecord(record) {
  const raw = record?.raw && typeof record.raw === 'object' ? record.raw : {};
  let leadName = textValue(record.leadName || findValue(raw, HEADER_ALIASES.leadName));
  if (!leadName) {
    const first = textValue(findValue(raw, HEADER_ALIASES.firstName));
    const last = textValue(findValue(raw, HEADER_ALIASES.lastName));
    leadName = [first, last].filter(Boolean).join(' ');
  }

  const service = resolveServiceType(findValue(raw, HEADER_ALIASES.service), record.defaultServiceType);
  const source = textValue(findValue(raw, HEADER_ALIASES.source)) || `Google Sheets - ${textValue(record.sourceLabel) || 'Lead Import'}`;
  const submittedAt = parseDate(findValue(raw, HEADER_ALIASES.submittedAt));
  const sourceUpdatedAt = parseDate(record.sourceUpdatedAt) || new Date();
  const metaLeadId = textValue(record.metaLeadId || findValue(raw, HEADER_ALIASES.metaLeadId));

  return {
    leadName,
    email: textValue(findValue(raw, HEADER_ALIASES.email)).toLowerCase(),
    phone: textValue(findValue(raw, HEADER_ALIASES.phone)),
    message: textValue(findValue(raw, HEADER_ALIASES.message)),
    pageUrl: textValue(findValue(raw, HEADER_ALIASES.pageUrl)),
    submittedAt,
    source,
    ...service,
    metaLeadId: metaLeadId || undefined,
    sourceKey: textValue(record.sourceKey),
    sourceSpreadsheetId: textValue(record.sourceSpreadsheetId),
    sourceSheetName: textValue(record.sourceSheetName),
    sourceRowId: textValue(record.sourceRowId),
    sourceUpdatedAt,
  };
}

module.exports = { normalizeHeader, mapSheetRecord, resolveServiceType };
