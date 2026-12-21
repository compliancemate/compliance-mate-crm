const isAdmin = (user) => ['owner', 'admin'].includes(user?.role);
const requireAdmin = (req, res, next) =>
  isAdmin(req.admin)
    ? next()
    : res.status(403).json({ success: false, message: 'Admin access required' });
// An employee loses access after Admin reassigns a lead to someone else.
const leadScope = (user) =>
  isAdmin(user) || user?.duty === 'Sales manager' ? {} : { assignedUser: user._id };
const leadFields = [
  'priority',
  'projectValue',
  'capacityTpd',
  'projectState',
  'district',
  'city',
  'landAvailability',
  'feedstocks',
  'otherFeedstock',
  'investmentBudget',
  'financing',
  'timeline',
  'requirements',
  'leadName',
  'serviceType',
  'otherServiceType',
  'phone',
  'email',
  'status',
  'followUps',
  'updates',
];
const pickLeadFields = (body) =>
  Object.fromEntries(leadFields.filter((k) => Object.hasOwn(body, k)).map((k) => [k, body[k]]));
module.exports = { isAdmin, requireAdmin, leadScope, pickLeadFields };
