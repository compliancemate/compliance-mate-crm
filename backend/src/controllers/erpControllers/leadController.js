const { insert } = require('../../services/leadAllocation');
const mongoose = require('mongoose');
const Lead = require('../../models/erpModels/Lead');
const { isAdmin, leadScope, pickLeadFields } = require('../../middlewares/roleAccess');
const { contacts, duplicate, spreadsheet } = require('./leadTools');
const conflict = (res) =>
  res.status(409).json({
    success: false,
    message:
      'A lead with this phone number or email already exists. Check existing leads or contact your admin.',
  });
function stageChange(req, data, before) {
  if (!data.status || data.status === before) return;
  const reason = data.status === 'lost' ? String(req.body.lostReason || '').trim() : '';
  if (data.status === 'lost' && !reason) throw new Error('Enter a reason for losing this lead.');
  data.lostReason = reason;
  return {
    from: before,
    to: data.status,
    by: [req.admin.name, req.admin.surname].filter(Boolean).join(' '),
    reason,
    at: new Date(),
  };
}
const validId = (id) => typeof id === 'string' && mongoose.isValidObjectId(id);
const employee = (id) =>
  mongoose.model('Admin').findOne({ _id: id, removed: false, enabled: true, role: 'employee' });
const safe = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.code === 11000) return conflict(res);
    res.status(400).json({ success: false, message: e.message });
  }
};
const assignFields = async (body) => {
  if (!body.assignedUser)
    return {
      assignedUser: null,
      assignedTo: typeof body.assignedTo === 'string' ? body.assignedTo.trim() : '',
    };
  if (!validId(body.assignedUser)) throw new Error('Invalid employee');
  const user = await employee(body.assignedUser);
  if (!user) throw new Error('Choose an active employee');
  return {
    assignedUser: user._id,
    assignedTo: [user.name, user.surname].filter(Boolean).join(' '),
  };
};
const create = safe(async (req, res) => {
  const data = pickLeadFields(req.body);
  if (
    data.status !== 'not_interested' &&
    (!Array.isArray(data.followUps) ||
      data.followUps.length === 0 ||
      data.followUps.some(
        (fu) =>
          !fu ||
          !fu.date ||
          !Number.isFinite(new Date(fu.date).getTime()) ||
          typeof fu.message !== 'string' ||
          !fu.message.trim()
      ))
  ) {
    return res.status(400).json({
      success: false,
      message: 'A follow-up date and time and message are required for each follow-up.',
    });
  }
  Object.assign(
    data,
    isAdmin(req.admin)
      ? await assignFields(req.body)
      : {
          assignedUser: req.admin._id,
          assignedTo: [req.admin.name, req.admin.surname].filter(Boolean).join(' '),
        }
  );

  data.status ||= 'new';
  data.stageHistory = [stageChange(req, data, '')];
  const lead = await insert({ ...data, createdBy: req.admin._id }, 'form');
  if (!lead) return conflict(res);
  res.status(201).json({ success: true, data: lead });
});
const list = safe(async (req, res) => {
  const leads = await Lead.find(leadScope(req.admin)).sort({ createdAt: -1 });
  const counts = new Map();
  for (const row of leads)
    for (const key of contacts(row)) counts.set(key, (counts.get(key) || 0) + 1);
  const duplicateIds = leads
    .filter((row) => contacts(row).some((key) => counts.get(key) > 1))
    .map((row) => row._id);
  res.json({ success: true, data: leads, duplicateIds });
});
const read = safe(async (req, res) => {
  if (!validId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid lead ID' });
  const lead = await Lead.findOne({ _id: req.params.id, ...leadScope(req.admin) });
  if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
  res.json({ success: true, data: lead });
});
const update = safe(async (req, res) => {
  if (!validId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid lead ID' });
  const data = pickLeadFields(req.body);
  const filter = { _id: req.params.id, ...leadScope(req.admin) };
  const current = await Lead.findOne(filter);
  if (!current) return res.status(404).json({ success: false, message: 'Lead not found' });
  if (await duplicate(data, current)) return conflict(res);
  if (
    data.followUps &&
    req.body.originalUpdate &&
    current.updatedAt &&
    current.updatedAt.toISOString() !== req.body.originalUpdate
  )
    return res
      .status(409)
      .json({ message: 'Another change was saved. Reopen this lead before editing.' });
  if (
    data.requirements &&
    current.requirements?.includes('DPR') &&
    !data.requirements.includes('DPR')
  ) {
    data.requirements = [...data.requirements, 'DPR'];
  }
  if (req.body.previousStage && req.body.previousStage !== current.status) {
    return res
      .status(409)
      .json({ message: 'The stage has changed. Refresh the board and try again.' });
  }
  if (current.converted && data.status && data.status !== 'won')
    return res
      .status(409)
      .json({ message: 'Converted clients stay in Won. Use Projects for delivery progress.' });
  if (
    data.status === 'lost' &&
    current.status === 'lost' &&
    typeof req.body.lostReason === 'string' &&
    req.body.lostReason.trim()
  )
    data.lostReason = req.body.lostReason.trim();
  const event = stageChange(req, data, current.status);
  if (
    isAdmin(req.admin) &&
    (Object.hasOwn(req.body, 'assignedUser') || Object.hasOwn(req.body, 'assignedTo'))
  ) {
    if (!req.body.assignedUser || String(current.assignedUser || '') !== req.body.assignedUser)
      Object.assign(data, await assignFields(req.body));
  }
  const change = { $set: data };
  if ('phone' in data || 'email' in data) {
    const keys = contacts({ phone: current.phone, email: current.email, ...data });
    if (JSON.stringify(keys) !== JSON.stringify(contacts(current))) {
      if (keys.length) data.contactKeys = keys;
      else change.$unset = { contactKeys: 1 };
    }
  }
  if (event) {
    filter.status = current.status;
    change.$push = { stageHistory: event };
  }
  const lead = await Lead.findOneAndUpdate(filter, change, { new: true, runValidators: true });
  if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
  res.json({ success: true, data: lead });
});
const exportLeads = safe(async (req, res) => {
  const ids = req.body?.leadIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 10000 || !ids.every(validId)) {
    return res.status(400).json({ message: 'Select between 1 and 10,000 leads.' });
  }
  const rows = await Lead.find({ _id: { $in: ids }, ...leadScope(req.admin) });
  const byId = new Map(rows.map((row) => [String(row._id), row]));
  const selected = [...new Set(ids)].map((id) => byId.get(id));
  if (selected.some((row) => !row))
    return res.status(409).json({ message: 'Refresh the list before exporting.' });
  res.attachment('leads.xlsx').send(spreadsheet(selected));
});
const deleteLead = safe(async (req, res) => {
  if (!isAdmin(req.admin))
    return res.status(403).json({ success: false, message: 'Admin access required' });
  if (!validId(req.params.id))
    return res.status(400).json({ success: false, message: 'Invalid lead ID' });
  const row = await Lead.findById(req.params.id);
  if (row?.converted || row?.hasFiles)
    return res.status(409).json({ message: 'Client or document records are linked to this lead.' });
  const lead = await Lead.findByIdAndDelete(req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
  res.json({ success: true, message: 'Lead deleted' });
});
const bulkDelete = safe(async (req, res) => {
  if (!isAdmin(req.admin))
    return res.status(403).json({ success: false, message: 'Admin access required' });
  const ids = req.body?.leadIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every(validId)) {
    return res.status(400).json({ success: false, message: 'Select 1 to 500 valid leads' });
  }
  const uniqueIds = [...new Set(ids.map((id) => id.toLowerCase()))];
  const filter = { _id: { $in: uniqueIds } };
  if ((await Lead.countDocuments(filter)) !== uniqueIds.length) {
    return res.status(409).json({
      success: false,
      message: 'Some leads no longer exist. Review the refreshed list and select again.',
    });
  }
  const selected = await Lead.find(filter).select('converted hasFiles');
  if (selected.some((l) => l.converted || l.hasFiles))
    return res
      .status(409)
      .json({ message: 'Remove leads with linked clients or files from your selection.' });
  const { deletedCount } = await Lead.deleteMany(filter);
  res.json({ success: true, deletedCount });
});
const assign = safe(async (req, res) => {
  if (!isAdmin(req.admin) && req.admin.duty !== 'Sales manager')
    return res.status(403).json({ success: false, message: 'Admin access required' });
  const ids = req.body.leadIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every(validId))
    return res.status(400).json({ success: false, message: 'Select 1 to 500 valid leads' });
  const uniqueIds = [...new Set(ids)];
  if ((await Lead.countDocuments({ _id: { $in: uniqueIds } })) !== uniqueIds.length)
    return res
      .status(404)
      .json({ success: false, message: 'Some leads no longer exist; refresh and retry' });
  const fields = await assignFields({ assignedUser: req.body.employeeId });
  if (!fields.assignedUser) throw new Error('Choose an active employee');
  const result = await Lead.updateMany({ _id: { $in: uniqueIds } }, { $set: fields });
  res.json({
    success: true,
    data: { matched: result.matchedCount, modified: result.modifiedCount },
    message: 'Leads assigned',
  });
});
const dashboard = safe(async (req, res) => {
  const leads = await Lead.find(leadScope(req.admin)).select(
    'status assignedUser assignedTo followUps'
  );
  const now = new Date(),
    tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const counts = {
    total: leads.length,
    new: 0,
    contacted: 0,
    qualified: 0,
    meeting: 0,
    assessment: 0,
    proposal: 0,
    negotiation: 0,
    lost: 0,
    won: 0,
    not_interested: 0,
    unassigned: 0,
    overdue: 0,
    upcoming: 0,
  };
  for (const lead of leads) {
    if (Object.hasOwn(counts, lead.status)) counts[lead.status]++;
    if (!lead.assignedUser) counts.unassigned++;
    for (const fu of lead.followUps || [])
      if (fu.status !== 'done' && fu.date) {
        const date = new Date(fu.date);
        if (date < now) counts.overdue++;
        else if (date < tomorrow) counts.upcoming++;
      }
  }
  let team = [];
  if (isAdmin(req.admin)) {
    const users = await mongoose
      .model('Admin')
      .find({ removed: false, role: 'employee' })
      .select('name surname enabled');
    team = users.map((user) => {
      const own = leads.filter((lead) => String(lead.assignedUser) === String(user._id));
      return {
        _id: user._id,
        name: [user.name, user.surname].filter(Boolean).join(' '),
        enabled: user.enabled,
        total: own.length,
        won: own.filter((x) => x.status === 'won').length,
        notInterested: own.filter((x) => x.status === 'not_interested').length,
      };
    });
  }
  res.json({ success: true, data: { counts, team } });
});
module.exports = {
  exportLeads,
  create,
  list,
  listAll: list,
  read,
  update,
  delete: deleteLead,
  bulkDelete,
  assign,
  dashboard,
};
