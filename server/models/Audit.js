const mongoose = require('mongoose');

const auditSchema = new mongoose.Schema(
  {
    type: { type: String, required: true }, // e.g., 'user.create', 'user.update', 'settings.update'
    entityType: { type: String },
    entityId: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    data: { type: Object },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Audit', auditSchema);
