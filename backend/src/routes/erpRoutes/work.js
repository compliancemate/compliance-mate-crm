const router = require('express').Router();
const m = require('mongoose');
const Joi = require('joi');
const multer = require('multer');
const Lead = require('../../models/erpModels/Lead');
const { isAdmin, requireAdmin, leadScope } = require('../../middlewares/roleAccess');
const { randomUUID } = require('crypto');
const opts = { timestamps: true, optimisticConcurrency: true };
const Client = m.model(
  'WorkClient',
  new m.Schema(
    {
      _id: m.Schema.Types.ObjectId,
      organization: String,
      address: String,
      gstin: String,
      services: String,
    },
    opts
  )
);
const Project = m.model(
  'WorkProject',
  new m.Schema(
    {
      lead: m.Schema.Types.ObjectId,
      name: String,
      manager: String,
      start: String,
      due: String,
      state: String,
      value: Number,
      steps: [{ title: String, due: String, done: Boolean, approval: String, owner: String }],
    },
    opts
  )
);
const Bill = m.model(
  'WorkBill',
  new m.Schema(
    {
      lead: m.Schema.Types.ObjectId,
      number: { type: String, unique: true },
      description: String,
      price: Number,
      discount: Number,
      gst: Number,
      due: String,
      status: String,
      invoice: String,
      invoicedAt: Date,
      seller: String,
      gstin: String,
      address: String,
      place: String,
      sac: String,
      payments: [{ amount: Number, reference: String, date: Date }],
    },
    opts
  )
);
const File = m.model(
  'WorkFile',
  new m.Schema(
    {
      lead: m.Schema.Types.ObjectId,
      project: String,
      name: String,
      category: String,
      state: String,
      type: String,
      bytes: { type: Buffer, select: false },
    },
    opts
  )
);
const safe = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    res
      .status(e.name === 'VersionError' ? 409 : 400)
      .json({
        message: e.isJoi
          ? e.message
          : e.code === 11000
            ? 'Record already exists'
            : e.name === 'VersionError'
              ? 'Changed by another user. Refresh first.'
              : 'Could not save this record. Check the fields and refresh.',
      });
  }
};
const valid = (schema, body) => Joi.object(schema).validateAsync(body, { stripUnknown: true });
const text = Joi.string().trim().max(500).allow('').default('');
const required = Joi.string().trim().max(500).required();
const day = Joi.string().isoDate().raw().required();
const amount = Joi.number().min(0).max(1e13).precision(2);
const money = (user) => isAdmin(user) || user.duty === 'Accounts';
const adminOrSales = (user) => isAdmin(user) || user.duty === 'Sales manager';
const leadFor = (req, id) => Lead.findOne({ _id: id, ...leadScope(req.admin) });
const allowed = (res) =>
  res.status(403).json({ message: 'This account cannot perform that action.' });
const types = ['Sales executive', 'Sales manager', 'Project manager', 'Accounts'];
router.get(
  '/access',
  safe(async (req, res) => {
    const user = req.admin;
    const employees =
      adminOrSales(user) || user.duty === 'Project manager'
        ? await m
            .model('Admin')
            .find({ role: 'employee', enabled: true, removed: false })
            .select('name surname duty')
        : [];
    res.json({
      duty: user.duty,
      employees,
      meta: isAdmin(user)
        ? Boolean(
            process.env.META_PAGE_ACCESS_TOKEN &&
              process.env.META_WEBHOOK_VERIFY_TOKEN &&
              process.env.META_APP_SECRET
          )
        : undefined,
    });
  })
);
router.post(
  '/access/:id',
  requireAdmin,
  safe(async (req, res) => {
    if (!types.includes(req.body.duty)) return allowed(res);
    const updated = await m
      .model('Admin')
      .findOneAndUpdate(
        { _id: req.params.id, role: 'employee', removed: false },
        { $set: { duty: req.body.duty } }
      );
    res.sendStatus(updated ? 200 : 404);
  })
);
router.get(
  '/',
  safe(async (req, res) => {
    const all = isAdmin(req.admin),
      accounts = money(req.admin);
    const ids = await Lead.find(leadScope(req.admin)).distinct('_id');
    const filter = { lead: { $in: ids } };
    const projects = await Project.find(
      all ? {} : { $or: [filter, { manager: String(req.admin._id) }] }
    );
    const managed = projects.filter((p) => p.manager === String(req.admin._id)).map((p) => p.lead);
    const clients = await Client.find(
      all || accounts ? {} : { _id: { $in: [...ids, ...managed] } }
    );
    const related = await Lead.find({ _id: { $in: clients.map((c) => c._id) } }).select(
      'leadName phone email city district projectState capacityTpd'
    );
    const bills = accounts ? await Bill.find({}).sort({ createdAt: -1 }) : [];
    const files = await File.find(
      all
        ? {}
        : {
            $or: [
              filter,
              {
                project: {
                  $in: projects
                    .filter((p) => p.manager === String(req.admin._id))
                    .map((p) => String(p._id)),
                },
              },
            ],
          }
    ).sort({ createdAt: -1 });
    res.json({ clients, related, projects, bills, files });
  })
);
router.post(
  '/client/:id',
  safe(async (req, res) => {
    const lead = await leadFor(req, req.params.id);
    if (!lead || lead.status !== 'won')
      return res.status(400).json({ message: 'Mark this lead Won before converting.' });
    const fields = await valid(
      { organization: text, services: text, address: text, gstin: text },
      req.body
    );
    await Lead.updateOne({ _id: lead._id }, { $set: { converted: true } });
    await Client.updateOne(
      { _id: lead._id },
      { $set: fields },
      { upsert: true, runValidators: true }
    );
    res.sendStatus(200);
  })
);
router.post(
  '/project',
  safe(async (req, res) => {
    const p = req.body.id
      ? await Project.findById(req.body.id)
      : new Project({ lead: req.body.lead });
    if (!p || (!isAdmin(req.admin) && (p.isNew || p.manager !== String(req.admin._id))))
      return allowed(res);
    if (!(await Client.exists({ _id: p.lead }))) return allowed(res);
    const fields = await valid(
      {
        name: required,
        manager: text,
        start: day,
        due: day,
        state: Joi.string().valid('Active', 'On hold', 'Completed').required(),
        value: amount.required(),
        steps: Joi.array()
          .max(80)
          .items(
            Joi.object({
              title: required,
              done: Joi.boolean(),
              due: text,
              owner: text,
              approval: text,
            })
          )
          .min(1)
          .required(),
      },
      req.body
    );
    if (fields.due < fields.start)
      return res.status(400).json({ message: 'Completion must follow project start.' });
    if (!isAdmin(req.admin)) {
      if (
        fields.steps.length !== p.steps.length ||
        fields.steps.some((s, i) => s.title !== p.steps[i].title)
      )
        return allowed(res);
      p.steps = fields.steps;
      p.state = fields.state;
    } else Object.assign(p, fields);
    await p.save();
    res.sendStatus(200);
  })
);
router.post(
  '/bill',
  safe(async (req, res) => {
    if (!money(req.admin) || !(await Client.exists({ _id: String(req.body.lead) })))
      return allowed(res);
    const fields = await valid(
      {
        description: required,
        price: amount.positive().required(),
        discount: amount.default(0),
        gst: amount.max(100).required(),
        due: day,
        seller: required,
        address: text,
        gstin: text,
        place: text,
        sac: text,
      },
      req.body
    );
    if (fields.discount >= fields.price)
      return res.status(400).json({ message: 'Discount must be less than the price.' });
    await Bill.create({
      ...fields,
      lead: req.body.lead,
      number: 'Q-' + randomUUID().slice(0, 12).toUpperCase(),
      status: 'Draft',
    });
    res.sendStatus(201);
  })
);
router.post(
  '/bill/:id',
  safe(async (req, res) => {
    if (!money(req.admin)) return allowed(res);
    const q = await Bill.findById(req.params.id);
    if (!q) return res.sendStatus(404);
    if (req.body.status === 'Payment' && q.status === 'Invoiced') {
      const payment = await valid(
        { amount: amount.positive().required(), reference: required },
        req.body
      );
      const total = Math.round((q.price - q.discount) * (100 + q.gst));
      const paid = q.payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0);
      if (
        paid + Math.round(payment.amount * 100) > total ||
        q.payments.some((p) => p.reference === payment.reference)
      )
        return res
          .status(400)
          .json({ message: 'Check the outstanding amount and use a unique payment reference.' });
      q.payments.push({ ...payment, date: new Date() });
    } else {
      const next = {
        Draft: ['Sent', 'Accepted', 'Declined'],
        Sent: ['Accepted', 'Declined'],
        Accepted: ['Invoiced'],
      };
      if (!next[q.status]?.includes(req.body.status))
        return res.status(409).json({ message: 'Refresh the quotation to check its status.' });
      q.status = req.body.status;
      if (q.status === 'Invoiced') {
        q.invoice = 'INV-' + q.number.slice(2);
        q.invoicedAt = new Date();
      }
    }
    await q.save();
    res.sendStatus(200);
  })
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
router.post(
  '/file/:id',
  upload.single('file'),
  safe(async (req, res) => {
    const lead = await leadFor(req, req.params.id);
    const { project, category } = await valid({ project: text, category: required }, req.body);
    const p = project ? await Project.findOne({ _id: project, lead: req.params.id }) : null;
    if ((project && !p) || (!lead && (!p || p.manager !== String(req.admin._id))))
      return allowed(res);
    const b = req.file?.buffer;
    const type =
      b?.subarray(0, 5).toString() === '%PDF-'
        ? 'application/pdf'
        : b?.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'image/png'
          : b?.subarray(0, 3).toString('hex') === 'ffd8ff'
            ? 'image/jpeg'
            : null;
    if (!type) return res.status(400).json({ message: 'Choose a PDF, JPEG or PNG up to 5 MB.' });
    await File.create({
      lead: req.params.id,
      project,
      name: req.file.originalname,
      category,
      state: 'Received',
      type,
      bytes: b,
    });
    await Lead.updateOne({ _id: req.params.id }, { $set: { hasFiles: true } });
    res.sendStatus(201);
  })
);
router.get(
  '/file/:id',
  safe(async (req, res) => {
    const file = await File.findById(req.params.id).select('+bytes');
    if (
      !file ||
      (!(await leadFor(req, file.lead)) &&
        !(
          file.project &&
          (await Project.exists({ _id: file.project, manager: String(req.admin._id) }))
        ))
    )
      return allowed(res);
    res.type(file.type).send(file.bytes);
  })
);
router.post(
  '/review/:id',
  requireAdmin,
  safe(async (req, res) => {
    if (!['Approved', 'Rejected', 'Received'].includes(req.body.state)) return allowed(res);
    await File.updateOne({ _id: req.params.id }, { $set: { state: req.body.state } });
    res.sendStatus(200);
  })
);
router.post(
  '/task/:id',
  safe(async (req, res) => {
    const lead = await leadFor(req, req.params.id);
    if (!lead) return allowed(res);
    if (req.body.task) {
      const task = lead.followUps.id(req.body.task);
      if (!task || task.status === 'done')
        return res.status(409).json({ message: 'Task already changed. Refresh.' });
      task.status = 'done';
      lead.updates.push({ message: 'Completed by ' + req.admin.name + ' · ' + task.message });
    } else {
      const task = await valid(
        { date: day, message: required, priority: text, kind: text },
        req.body
      );
      lead.followUps.push(task);
    }
    lead.increment();
    await lead.save();
    res.sendStatus(200);
  })
);
module.exports = router;
