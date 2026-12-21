const mongoose = require('mongoose');
const Lead = require('../models/erpModels/Lead');
const { contacts, duplicate } = require('../controllers/erpControllers/leadTools');
const Rule = mongoose.model(
  'LeadAllocation',
  new mongoose.Schema(
    {
      _id: String,
      enabled: Boolean,
      mode: String,
      shares: [{ _id: false, id: String, weight: Number }],
      cursor: { type: Number, default: 0 },
      revision: String,
      changedBy: mongoose.Schema.Types.ObjectId,
    },
    { timestamps: true }
  )
);
const key = 'incoming';
const staff = async () =>
  (
    await mongoose
      .model('Admin')
      .find({ enabled: true, removed: false, role: 'employee' })
      .select('name surname email duty')
      .sort({ _id: 1 })
  ).map((u) => ({
    id: String(u._id),
    name: [u.name, u.surname].filter(Boolean).join(' ') || u.email,
    email: u.email,
    duty: u.duty || 'Sales executive',
  }));
function checkPlan(mode, shares, users) {
  if (!['equal', 'custom'].includes(mode) || !Array.isArray(shares) || !shares.length)
    throw Error('Choose at least one employee.');
  const unique = new Set();
  const result = shares.map((s) => {
    if (!users.some((u) => u.id === s?.id) || unique.has(s.id))
      throw Error('Select different active employee accounts.');
    unique.add(s.id);
    if (mode === 'custom' && (!Number.isInteger(s.weight) || s.weight < 1 || s.weight > 100))
      throw Error('Use whole percentages from 1 to 100.');
    return { id: s.id, weight: mode === 'equal' ? 1 : s.weight };
  });
  if (mode === 'custom' && result.reduce((sum, r) => sum + r.weight, 0) !== 100)
    throw Error('Custom percentages must total 100%.');
  return result;
}
// Smooth weighted round robin. The cursor is incremented atomically in MongoDB.
function wheel(shares) {
  const total = shares.reduce((sum, s) => sum + s.weight, 0);
  const scores = shares.map(() => 0);
  return Array.from({ length: total }, () => {
    let max = 0;
    shares.forEach(({ weight }, i) => {
      scores[i] += weight;
      if (scores[i] > scores[max]) max = i;
    });
    scores[max] -= total;
    return shares[max].id;
  });
}
function owner(u) {
  return { assignedUser: u.id, assignedTo: u.name };
}
const unassigned = {
  assignedUser: null,
  assignedTo: { $in: [null, ''] },
  converted: { $ne: true },
  status: { $nin: ['not_interested', 'lost', 'won'] },
  archivedAt: null,
};
async function distributeNew(lead, channel) {
  if (lead.assignedUser || lead.assignedTo) return;
  const rule = await Rule.findOneAndUpdate(
    { _id: key, enabled: true },
    { $inc: { cursor: 1 } },
    { new: true, timestamps: false }
  );
  if (!rule) {
    if (channel !== 'meta' || (await Rule.exists({ _id: key }))) return;
    // Keep the previous Meta default until an administrator first saves settings.
    const eligible = (await staff()).filter((u) =>
      ['Sales executive', 'Sales manager'].includes(u.duty)
    );
    if (!eligible.length) return;
    const counter = await Rule.findOneAndUpdate(
      { _id: 'legacyMeta' },
      { $inc: { cursor: 1 } },
      { upsert: true, new: true }
    );
    return eligible[(counter.cursor - 1) % eligible.length];
  }
  const users = await staff();
  const cycle = wheel(rule.shares.filter((s) => users.some((u) => u.id === s.id)));
  if (!cycle.length) return;
  return users.find((u) => u.id === cycle[(rule.cursor - 1) % cycle.length]);
}
async function insert(data, channel, index) {
  const keys = contacts(data);
  if (index ? keys.some((k) => index.has(k)) : await duplicate(data)) return null;
  let lead;
  try {
    lead = await Lead.create({ ...data, contactKeys: keys.length ? keys : undefined });
  } catch (e) {
    if (e.code === 11000) return null;
    throw e;
  }
  if (index) keys.forEach((k) => index.add(k));
  if (!lead.assignedUser && !lead.assignedTo) {
    try {
      const user = await distributeNew(lead, channel);
      if (user) {
        const assigned = await Lead.findOneAndUpdate(
          { _id: lead._id, assignedUser: null, assignedTo: { $in: [null, ''] }, archivedAt: null },
          { $set: owner(user) },
          { new: true }
        );
        if (assigned) return assigned;
      }
    } catch (err) {
      console.error(
        'Lead stored; check unassigned leads after routing failure',
        String(lead._id),
        err.name
      );
    }
  }
  return lead;
}
module.exports = { Rule, key, staff, checkPlan, wheel, owner, unassigned, insert };
