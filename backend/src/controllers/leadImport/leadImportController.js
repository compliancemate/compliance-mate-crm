const { insert } = require('../../services/leadAllocation');
const xlsx = require('xlsx');
const { contacts, contactIndex } = require('../erpControllers/leadTools');
const fs = require('fs');
const Lead = require('../../models/erpModels/Lead');

const VALID_SERVICE_TYPES = [
  'Lithium Recycling',
  'Tyre Recycling',
  'Biogas',
  'Plastic Recycling',
  'E-waste Recycling',
  'RVSF',
  'Used Oil Recycling',
  'EPR Compliance',
  'Environmental Licensing',
  'Digital Marketing',
  'Restaurant & Cafe Setup',
  'Licence',
  'Other',
];

exports.importLeads = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const filePath = req.file.path;
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

    const employees = await require('mongoose')
      .model('Admin')
      .find({ role: 'employee', enabled: true, removed: false });
    const seen = await contactIndex();
    let imported = 0;
    let skipped = [];

    for (const row of rows) {
      const rawAssignedTo =
        row['Assigned To'] || row['assignedTo'] || row['Employee'] || row['employee'];

      const accountMatches = employees.filter((user) =>
        [user.name, [user.name, user.surname].filter(Boolean).join(' '), user.email].some(
          (name) =>
            name.toLowerCase() ===
            String(rawAssignedTo || '')
              .trim()
              .toLowerCase()
        )
      );
      const account = accountMatches.length === 1 ? accountMatches[0] : null;
      const VALID_STATUSES = ['new', 'contacted', 'qualified', 'won', 'not_interested'];
      const rawStatus = String(row['Status'] || row['status'] || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      const matchedStatus = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'new';

      const rawServiceType = row['Service Type'] || row['serviceType'] || row['Service'];
      const matchedServiceType = VALID_SERVICE_TYPES.find(
        (type) =>
          type.toLowerCase() ===
          String(rawServiceType || '')
            .trim()
            .toLowerCase()
      );

      const rawUpdate = row['Update'] || row['update'] || row['Notes'] || row['notes'];

      const leadData = {
        leadName: row['Name'] || row['name'] || row['Lead Name'] || row['leadName'],
        email: row['Email'] || row['email'],
        phone: String(row['Phone'] || row['phone'] || ''),
        assignedTo: account
          ? [account.name, account.surname].filter(Boolean).join(' ')
          : String(rawAssignedTo || '').trim(),
        assignedUser: account ? account._id : null,
        createdBy: req.admin._id,
        serviceType: matchedServiceType || undefined,
        status: matchedStatus,
        source: row['Source'] || row['source'] || 'Sheet Import',
        updates:
          rawUpdate && String(rawUpdate).trim() ? [{ message: String(rawUpdate).trim() }] : [],
      };

      if (!leadData.leadName) {
        skipped.push({ row, reason: 'Missing leadName' });
        continue;
      }

      const keys = contacts(leadData);
      if (keys.some((key) => seen.has(key))) {
        skipped.push({ reason: 'Duplicate phone or email' });
        continue;
      }
      if (!(await insert(leadData, 'import', seen))) {
        skipped.push({ reason: 'Duplicate phone or email' });
        continue;
      }
      imported++;
    }

    fs.unlinkSync(filePath);

    res.json({
      success: true,
      result: {
        imported,
        duplicates: skipped.filter((item) => item.reason.startsWith('Duplicate')).length,
        skippedCount: skipped.length,
        skipped,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  } finally {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  }
};
