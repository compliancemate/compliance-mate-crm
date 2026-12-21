const Lead = require('../../models/erpModels/Lead');
const xlsx = require('xlsx');

function contacts(row) {
  const digits = String(row?.phone || '').replace(/\D/g, '');
  const phone = digits.replace(/^(?:0091|91|0)(?=[6-9]\d{9}$)/, '');
  const email = String(row?.email || '')
    .trim()
    .toLowerCase();
  return [
    phone.length >= 7 ? 'p:' + phone : '',
    /^[^\s@]+@[^\s@]+$/.test(email) ? 'e:' + email : '',
  ].filter(Boolean);
}

async function contactIndex(exclude) {
  const rows = await Lead.find({}).select('_id phone email');
  return new Set(rows.filter((row) => String(row._id) !== exclude).flatMap(contacts));
}

async function duplicate(data, current) {
  const existing = contacts(current);
  const changed = contacts(data).filter((key) => !existing.includes(key));
  if (!changed.length) return false;
  const index = await contactIndex(current && String(current._id));
  return changed.some((key) => index.has(key));
}

function spreadsheet(rows) {
  const records = rows.map((row) => ({
    'Lead Name': row.leadName,
    Phone: String(row.phone || ''),
    Email: row.email,
    'Assigned To': row.assignedTo,
    Status: row.status,
    Priority: row.priority,
    'Service Type': row.serviceType === 'Other' ? row.otherServiceType : row.serviceType,
    'Capacity (TPD)': row.capacityTpd,
    State: row.projectState,
    District: row.district,
    City: row.city,
    Land: row.landAvailability,
    Feedstocks: (row.feedstocks || []).join(', '),
    'Other feedstock': row.otherFeedstock,
    Investment: row.investmentBudget,
    Financing: row.financing,
    Timeline: row.timeline,
    Requirements: (row.requirements || []).filter((v) => v !== 'DPR').join(', '),
    'Project value (INR)': row.projectValue,
    'Lost reason': row.lostReason,
    'Created (UTC)': row.createdAt ? new Date(row.createdAt).toISOString() : '',
  }));
  const book = xlsx.utils.book_new();
  const sheet = xlsx.utils.json_to_sheet(records);
  sheet['!cols'] = Object.keys(records[0]).map(() => ({ wch: 23 }));
  xlsx.utils.book_append_sheet(book, sheet, 'Leads');
  return xlsx.write(book, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { contacts, contactIndex, duplicate, spreadsheet };
