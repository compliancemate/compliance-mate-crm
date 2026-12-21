const router = require('express').Router();
const { randomUUID } = require('crypto');
const { requireAdmin } = require('../../middlewares/roleAccess');
const Lead = require('../../models/erpModels/Lead');
const {
  Rule,
  key,
  staff,
  checkPlan,
  wheel,
  owner,
  unassigned,
} = require('../../services/leadAllocation');
const { groups, fingerprint } = require('../../services/leadGroups');
const safe = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
};
router.use(requireAdmin);
async function available() {
  return Lead.find(unassigned).select('_id updatedAt').sort({ createdAt: 1, _id: 1 }).lean();
}
const snapshot = (rows) => fingerprint(rows.map((r) => [r._id, r.updatedAt]));
router.get(
  '/settings',
  safe(async (req, res) => {
    const [users, rule, rows] = await Promise.all([staff(), Rule.findById(key), available()]);
    res.json({ users, rule, count: rows.length, snapshot: snapshot(rows) });
  })
);
router.post(
  '/settings',
  safe(async (req, res) => {
    const { mode, enabled, revision } = req.body;
    if (typeof enabled !== 'boolean') throw Error('Choose an automation setting.');
    const shares =
      enabled || req.body.shares?.length ? checkPlan(mode, req.body.shares, await staff()) : [];
    const previous = await Rule.findById(key);
    if ((previous?.revision || '') !== (revision || ''))
      throw Error('Settings changed. Reopen this window.');
    const changes = { mode, enabled, shares, revision: randomUUID(), changedBy: req.admin._id };
    if (
      !previous ||
      previous.mode !== mode ||
      JSON.stringify(previous.shares) !== JSON.stringify(shares)
    )
      changes.cursor = 0;
    const rule = await Rule.findOneAndUpdate(
      { _id: key, revision: previous?.revision || null },
      { $set: changes },
      { new: true, upsert: !previous }
    );
    if (!rule) throw Error('Refresh and try again.');
    res.json({ rule });
  })
);
router.post(
  '/distribute',
  safe(async (req, res) => {
    const users = await staff(),
      plan = checkPlan(req.body.mode, req.body.shares, users);
    const rows = await available();
    if (!rows.length || req.body.snapshot !== snapshot(rows))
      return res.status(409).json({ message: 'The unassigned list changed. Refresh the preview.' });
    const cycle = wheel(plan),
      byUser = new Map(users.map((u) => [u.id, u]));
    const writes = rows.map((r, i) => {
      const id = cycle[i % cycle.length];
      return {
        updateOne: {
          filter: { ...unassigned, _id: r._id, updatedAt: r.updatedAt || null },
          update: { $set: owner(byUser.get(id)) },
        },
      };
    });
    const result = await Lead.bulkWrite(writes, { ordered: false });
    res.json({ assigned: result.modifiedCount, skipped: rows.length - result.modifiedCount });
  })
);
async function review() {
  const rows = await Lead.find({})
    .select(
      'leadName phone email status converted hasFiles assignedUser assignedTo createdAt updatedAt updates._id followUps._id'
    )
    .lean();
  return groups(rows);
}
router.get(
  '/duplicates',
  safe(async (req, res) => {
    const [items, archived] = await Promise.all([
      review(),
      Lead.find({ archivedAt: { $ne: null } })
        .select('leadName phone email archivedAt duplicateOf')
        .sort({ archivedAt: -1 })
        .lean(),
    ]);
    res.json({ items, archived });
  })
);
router.post(
  '/cleanup',
  safe(async (req, res) => {
    const { choices } = req.body;
    if (!Array.isArray(choices) || !choices.length || choices.length > 2000)
      throw Error('Choose 1–2,000 groups.');
    const groupsByKey = new Map((await review()).map((g) => [g.token, g]));
    const actions = choices.map(({ token, keep }) => {
      const g = groupsByKey.get(token);
      groupsByKey.delete(token);
      if (
        !g ||
        g.blocked ||
        !g.rows.some((r) => r.id === keep) ||
        g.rows.some((r) => r.locked && r.id !== keep)
      )
        throw Error('A group changed or has protected records. Refresh and review.');
      return {
        survivor: g.rows.find((r) => r.id === keep),
        copies: g.rows.filter((r) => r.id !== keep),
      };
    });
    let archived = 0,
      skipped = 0;
    const archivedAt = new Date();
    for (const { survivor, copies } of actions) {
      // Claim the retained record first. Stale simultaneous reviews cannot archive both copies.
      const lock = await Lead.updateOne(
        { _id: survivor.id, updatedAt: survivor.updated || null, archivedAt: null },
        { $set: { reviewedAt: archivedAt } }
      );
      if (!lock.matchedCount) {
        skipped += copies.length;
        continue;
      }
      const result = await Lead.bulkWrite(
        copies.map((r) => ({
          updateOne: {
            filter: {
              _id: r.id,
              updatedAt: r.updated || null,
              archivedAt: null,
              converted: { $ne: true },
              hasFiles: { $ne: true },
              status: { $ne: 'won' },
            },
            update: {
              $set: { archivedAt, archivedBy: req.admin._id, duplicateOf: survivor.id },
              $unset: { contactKeys: 1 },
            },
          },
        }))
      );
      archived += result.modifiedCount;
      skipped += copies.length - result.modifiedCount;
    }
    res.json({ archived, skipped });
  })
);
router.post(
  '/restore',
  safe(async (req, res) => {
    const result = await Lead.updateMany(
      { archivedAt: { $ne: null }, ...(req.body.id === 'all' ? {} : { _id: String(req.body.id) }) },
      { $unset: { archivedAt: 1, duplicateOf: 1, archivedBy: 1 } }
    );
    res.json({ restored: result.modifiedCount });
  })
);
module.exports = router;
