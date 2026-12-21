const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema(
  {
    archivedAt: Date,
    reviewedAt: Date,
    archivedBy: mongoose.Schema.Types.ObjectId,
    duplicateOf: mongoose.Schema.Types.ObjectId,
    contactKeys: { type: [String], default: undefined, select: false },
    metaLeadId: { type: String, unique: true, sparse: true },
    // Stable source identity used by Google Sheets sync. Existing CRM records remain unchanged.
    sourceKey: { type: String, unique: true, sparse: true },
    sourceSpreadsheetId: String,
    sourceSheetName: String,
    sourceRowId: String,
    sourceUpdatedAt: Date,
    leadName: { type: String, required: true },
    assignedTo: String,
    assignedUser: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', index: true },
    serviceType: {
      type: String,
      enum: [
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
      ],
    },
    otherServiceType: String,

    company: { type: String, trim: true, maxlength: 160 },
    priority: { type: String, enum: ['Hot', 'Warm', 'Cold'] },
    campaignName: { type: String, trim: true, maxlength: 160 },
    adName: { type: String, trim: true, maxlength: 160 },
    capacityTpd: { type: Number, min: 0.001 },
    projectState: { type: String, trim: true, maxlength: 160 },
    district: { type: String, trim: true, maxlength: 160 },
    city: { type: String, trim: true, maxlength: 160 },
    landAvailability: {
      type: String,
      enum: ['Owned', 'Leased', 'Not Available', 'Under Arrangement'],
    },
    feedstocks: {
      type: [
        {
          type: String,
          enum: [
            'Cattle Dung',
            'Press Mud',
            'Agricultural Waste',
            'Municipal Organic Waste',
            'Other',
          ],
        },
      ],
      default: undefined,
    },
    otherFeedstock: { type: String, trim: true, maxlength: 160 },
    investmentBudget: {
      type: String,
      enum: [
        'Below ₹1 Crore',
        '₹1–3 Crore',
        '₹3–5 Crore',
        '₹5–10 Crore',
        'Above ₹10 Crore',
        'Not Decided',
      ],
    },
    financing: {
      type: String,
      enum: ['Own Investment', 'Bank Loan Required', 'Both', 'Not Decided'],
    },
    dprRequirement: { type: String, enum: ['Required', 'Already Available', 'Not Required'] },
    timeline: {
      type: String,
      enum: ['Immediate', 'Within 3 Months', 'Within 6 Months', 'Within 12 Months', 'Not Decided'],
    },
    requirements: {
      type: [
        {
          type: String,
          enum: [
            'Plant Setup',
            'DPR',
            'Feasibility Study',
            'Licences',
            'Certifications',
            'Financial Assistance',
            'Technical Consultancy',
          ],
        },
      ],
      default: undefined,
    },
    phone: String,
    email: String,
    message: String,
    pageUrl: String,
    submittedAt: Date,
    source: String,
    projectValue: { type: Number, min: 0 },
    lostReason: { type: String, trim: true, maxlength: 500 },
    stageHistory: [{ from: String, to: String, by: String, reason: String, at: Date }],
    status: {
      type: String,
      enum: [
        'new',
        'contacted',
        'qualified',
        'meeting',
        'assessment',
        'proposal',
        'negotiation',
        'lost',
        'won',
        'not_interested',
      ],
      default: 'new',
    },
    // Support Multiple Follow-ups
    converted: Boolean,
    hasFiles: Boolean,
    followUps: [
      {
        priority: String,
        kind: String,
        date: {
          type: Date,
          required: true,
        },
        message: {
          type: String,
          trim: true,
        },
        status: {
          type: String,
          enum: ['pending', 'done'],
          default: 'pending',
        },
      },
    ],

    updates: [
      {
        message: {
          type: String,
          trim: true,
          required: true,
        },
        date: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  {
    timestamps: true,
  }
);

// Legacy rows remain untouched. New writes also enforce contact uniqueness during concurrent imports.
leadSchema.index({ contactKeys: 1 }, { unique: true, sparse: true });
leadSchema.pre(
  [
    'find',
    'findOne',
    'findOneAndUpdate',
    'findOneAndDelete',
    'updateOne',
    'updateMany',
    'deleteMany',
    'countDocuments',
  ],
  function () {
    if (!Object.hasOwn(this.getFilter(), 'archivedAt')) this.where({ archivedAt: null });
  }
);
// Optional: Add index for better performance on follow-up queries
leadSchema.index({ 'followUps.date': 1 });

// Virtual to get the next upcoming follow-up (useful for notifications)
leadSchema.virtual('nextFollowUp').get(function () {
  if (!this.followUps || this.followUps.length === 0) return null;

  const today = new Date();
  const upcoming = this.followUps
    .filter((fu) => fu.status === 'pending' && fu.date >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  return upcoming.length > 0 ? upcoming[0] : null;
});

module.exports = mongoose.model('Lead', leadSchema);
