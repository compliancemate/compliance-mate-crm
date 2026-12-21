const { createHash } = require('crypto');
const { contacts } = require('../controllers/erpControllers/leadTools');
const fingerprint = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const protect = (r) => !!(r.converted || r.hasFiles || r.status === 'won');
function score(r) {
  return [
    Number(protect(r)),
    [
      'new',
      'contacted',
      'qualified',
      'meeting',
      'assessment',
      'proposal',
      'negotiation',
      'won',
    ].indexOf(r.status),
    r.updates?.length || 0,
    r.followUps?.length || 0,
    Number(!!r.assignedUser),
    contacts(r).length,
  ];
}
function compare(a, b) {
  const x = score(a),
    y = score(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
  return String(a._id).localeCompare(String(b._id));
}
function groups(rows) {
  // Form connected components. Never automatically collapse a chain of unrelated contacts.
  const parent = rows.map((_, i) => i),
    first = new Map(),
    buckets = new Map();
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  rows.forEach((row, i) =>
    contacts(row).forEach((k) => {
      if (first.has(k)) parent[root(i)] = root(first.get(k));
      else first.set(k, i);
    })
  );
  rows.forEach((r, i) => {
    const key = root(i);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  });
  return [...buckets.values()]
    .filter((list) => list.length > 1)
    .map((list) => {
      list.sort(compare);
      const keys = new Set(list.flatMap(contacts));
      const common = contacts(list[0]).filter((k) => list.every((r) => contacts(r).includes(k)));
      const locked = list.filter(protect);
      const blocked =
        locked.length > 1
          ? 'Multiple won leads, clients or linked files'
          : !common.length
            ? 'Linked contacts without a single shared phone or email'
            : '';
      const versions = list.map((r) => [
        r._id,
        r.updatedAt,
        r.phone,
        r.email,
        r.status,
        r.converted,
        r.hasFiles,
      ]);
      const conflicts = ['p:', 'e:'].some(
        (prefix) => [...keys].filter((k) => k.startsWith(prefix)).length > 1
      );
      const differentNames =
        new Set(list.map((r) => r.leadName?.trim().toLowerCase().replace(/\s+/g, ' '))).size > 1;
      return {
        token: fingerprint(versions),
        blocked,
        review: conflicts || differentNames,
        match: common.map((k) => (k.startsWith('p:') ? 'phone' : 'email')).join(' + '),
        rows: list.map((r) => ({
          id: String(r._id),
          name: r.leadName,
          phone: r.phone,
          email: r.email,
          stage: r.status,
          owner: r.assignedTo,
          notes: r.updates?.length || 0,
          tasks: r.followUps?.length || 0,
          created: r.createdAt,
          updated: r.updatedAt,
          locked: protect(r),
        })),
      };
    });
}
module.exports = { groups, fingerprint };
