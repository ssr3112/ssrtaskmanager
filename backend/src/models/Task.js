const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, maxlength: 1000 },
  },
  { timestamps: true }
);

// Per-member progress update: status + their own description/note
const memberProgressSchema = new mongoose.Schema(
  {
    user:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status:      { type: String, enum: ['todo','in-progress','review','done'], default: 'todo' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    updatedAt:   { type: Date, default: Date.now },
  },
  { _id: false }
);

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      minlength: [2, 'Title must be at least 2 characters'],
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
      default: '',
    },
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: [true, 'Project is required'],
    },
    // Multi-assignee array (replaces single assignee)
    assignees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Legacy single assignee kept for backward compat (auto-migrated on read)
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Overall task status (set by admin or derived)
    status: {
      type: String,
      enum: ['todo', 'in-progress', 'review', 'done'],
      default: 'todo',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
    },
    dueDate:     { type: Date, default: null },
    tags:        [{ type: String, trim: true, maxlength: 30 }],
    comments:    [commentSchema],
    // Per-member progress: each assigned member posts their own status + description
    memberProgress: [memberProgressSchema],
    completedAt: { type: Date, default: null },
    order:       { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  }
);

// Indexes
taskSchema.index({ project: 1, status: 1 });
taskSchema.index({ assignees: 1 });
taskSchema.index({ assignee: 1 });
taskSchema.index({ createdBy: 1 });
taskSchema.index({ dueDate: 1 });

// Virtual: isOverdue
taskSchema.virtual('isOverdue').get(function () {
  if (!this.dueDate || this.status === 'done') return false;
  return new Date() > new Date(this.dueDate);
});

// Auto-set completedAt
taskSchema.pre('save', function (next) {
  if (this.isModified('status')) {
    if (this.status === 'done' && !this.completedAt) this.completedAt = new Date();
    else if (this.status !== 'done') this.completedAt = null;
  }
  // Keep legacy assignee in sync with first assignee
  if (this.isModified('assignees')) {
    this.assignee = this.assignees?.[0] || null;
  }
  next();
});

const Task = mongoose.model('Task', taskSchema);
module.exports = Task;
