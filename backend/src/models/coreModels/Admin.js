const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const adminSchema = new Schema({
  removed: {
    type: Boolean,
    default: false,
  },
  enabled: {
    type: Boolean,
    default: false,
  },

  email: {
    type: String,
    lowercase: true,
    trim: true,
    required: true,
  },
  name: { type: String, required: true },
  surname: { type: String },
  photo: {
    type: String,
    trim: true,
  },
  created: {
    type: Date,
    default: Date.now,
  },
  duty: {
    type: String,
    enum: ['Sales manager', 'Project manager', 'Accounts', 'Sales executive'],
    default: 'Sales executive',
  },
  role: {
    type: String,
    default: 'owner',
    enum: ['owner', 'admin', 'employee'],
  },
});

// Existing owner accounts remain valid; concurrent employee creation is email-unique.
adminSchema.index({ email: 1 }, { unique: true });

module.exports = mongoose.model('Admin', adminSchema);
