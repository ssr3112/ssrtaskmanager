const Task = require('../models/Task');
const Project = require('../models/Project');
const ApiResponse = require('../utils/apiResponse');
const catchAsync = require('../utils/catchAsync');

// ─── helpers ────────────────────────────────────────────────────────────────

const enrichOverdue = (tasks) => {
  const now = new Date();
  return tasks.map((t) => ({
    ...t,
    isOverdue: t.dueDate && t.status !== 'done' && new Date(t.dueDate) < now,
  }));
};

const isAssignedTo = (task, userId) => {
  const uid = userId.toString();
  const inArray = (task.assignees || []).some(
    (a) => (a._id || a).toString() === uid
  );
  const legacy = task.assignee?._id?.toString() === uid ||
                 task.assignee?.toString() === uid;
  return inArray || legacy;
};

// ─── GET /api/v1/projects/:projectId/tasks ──────────────────────────────────
const getTasksByProject = catchAsync(async (req, res) => {
  const { status, priority, page = 1, limit = 50 } = req.query;
  const filter = { project: req.params.projectId };
  if (status)   filter.status   = status;
  if (priority) filter.priority = priority;

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate('assignees', 'name email avatar')
      .populate('assignee',  'name email avatar')
      .populate('createdBy', 'name email')
      .populate('memberProgress.user', 'name email avatar')
      .sort({ order: 1, createdAt: -1 })
      .skip(skip).limit(parseInt(limit)).lean(),
    Task.countDocuments(filter),
  ]);

  return ApiResponse.paginated(res, enrichOverdue(tasks), {
    total, page: parseInt(page), limit: parseInt(limit),
    pages: Math.ceil(total / parseInt(limit)),
  });
});

// ─── GET /api/v1/tasks/my ───────────────────────────────────────────────────
const getMyTasks = catchAsync(async (req, res) => {
  const { status, priority } = req.query;
  const isAdmin = req.user.role === 'admin';

  const filter = isAdmin ? {} : {
    $or: [
      { assignees: req.user._id },
      { assignee:  req.user._id },
    ],
  };
  if (status)   filter.status   = status;
  if (priority) filter.priority = priority;

  const tasks = await Task.find(filter)
    .populate('project',  'name color')
    .populate('assignees','name email avatar')
    .populate('assignee', 'name email avatar')
    .populate('memberProgress.user', 'name email avatar')
    .sort({ dueDate: 1, createdAt: -1 }).lean();

  return ApiResponse.success(res, { tasks: enrichOverdue(tasks) });
});

// ─── GET /api/v1/tasks/dashboard-stats ─────────────────────────────────────
const getDashboardStats = catchAsync(async (req, res) => {
  const userId  = req.user._id;
  const isAdmin = req.user.role === 'admin';
  const now     = new Date();

  const taskFilter = isAdmin ? {} : {
    $or: [{ assignees: userId }, { assignee: userId }],
  };

  const [totalTasks, myTasksCount, statusBreakdown, priorityBreakdown, recentTasks, overdueTasks] =
    await Promise.all([
      Task.countDocuments(taskFilter),
      Task.countDocuments({ $or: [{ assignees: userId }, { assignee: userId }] }),
      Task.aggregate([{ $match: taskFilter }, { $group: { _id: '$status',   count: { $sum: 1 } } }]),
      Task.aggregate([{ $match: taskFilter }, { $group: { _id: '$priority', count: { $sum: 1 } } }]),
      Task.find(taskFilter)
        .populate('assignees','name avatar')
        .populate('project',  'name color')
        .sort({ createdAt: -1 }).limit(10).lean(),
      Task.countDocuments({ ...taskFilter, status: { $ne:'done' }, dueDate: { $lt: now, $ne: null } }),
    ]);

  return ApiResponse.success(res, {
    stats: {
      totalTasks, myTasks: myTasksCount, overdueTasks,
      statusBreakdown:   Object.fromEntries(statusBreakdown.map((s) => [s._id, s.count])),
      priorityBreakdown: Object.fromEntries(priorityBreakdown.map((p) => [p._id, p.count])),
      recentTasks: enrichOverdue(recentTasks),
    },
  });
});

// ─── GET /api/v1/tasks/member-progress-report  (admin only) ─────────────────
// Returns every assigned member's progress across all tasks → CSV-ready
const getMemberProgressReport = catchAsync(async (req, res) => {
  const { projectId } = req.query;
  const filter = {};
  if (projectId) filter.project = projectId;

  const tasks = await Task.find(filter)
    .populate('project',  'name')
    .populate('assignees','name email')
    .populate('assignee', 'name email')
    .populate('memberProgress.user', 'name email')
    .lean();

  // Flatten to one row per (task × member)
  const rows = [];
  for (const task of tasks) {
    const allAssignees = task.assignees?.length ? task.assignees : (task.assignee ? [task.assignee] : []);
    for (const assignee of allAssignees) {
      const uid = (assignee._id || assignee).toString();
      const progress = (task.memberProgress || []).find(
        (p) => (p.user?._id || p.user).toString() === uid
      );
      rows.push({
        taskId:          task._id.toString(),
        taskTitle:       task.title,
        project:         task.project?.name || '',
        memberId:        uid,
        memberName:      assignee.name  || '',
        memberEmail:     assignee.email || '',
        memberStatus:    progress?.status      || 'not-updated',
        memberNote:      progress?.description || '',
        memberUpdatedAt: progress?.updatedAt   ? new Date(progress.updatedAt).toISOString() : '',
        taskDueDate:     task.dueDate          ? new Date(task.dueDate).toISOString().slice(0,10) : '',
        taskPriority:    task.priority,
        taskOverallStatus: task.status,
      });
    }
  }

  return ApiResponse.success(res, { report: rows, total: rows.length });
});

// ─── POST /api/v1/projects/:projectId/tasks ─────────────────────────────────
const createTask = catchAsync(async (req, res) => {
  const { title, description, assignees = [], priority, status, dueDate, tags } = req.body;

  const task = await Task.create({
    title, description,
    project:   req.params.projectId,
    assignees: assignees,
    assignee:  assignees[0] || null,
    createdBy: req.user._id,
    priority, status,
    dueDate: dueDate || null,
    tags,
    // Pre-seed memberProgress entries for every assignee
    memberProgress: assignees.map((uid) => ({ user: uid, status: 'todo', description: '' })),
  });

  // Auto-add each assignee as project member
  if (assignees.length) {
    const project = await Project.findById(req.params.projectId);
    if (project) {
      let changed = false;
      for (const uid of assignees) {
        const already = project.members.some((m) => m.user.toString() === uid.toString());
        if (!already) { project.members.push({ user: uid, role: 'member' }); changed = true; }
      }
      if (changed) await project.save();
    }
  }

  await task.populate([
    { path: 'assignees',  select: 'name email avatar' },
    { path: 'createdBy',  select: 'name email' },
    { path: 'memberProgress.user', select: 'name email avatar' },
  ]);

  return ApiResponse.created(res, { task }, 'Task created successfully');
});

// ─── GET /api/v1/tasks/:id ───────────────────────────────────────────────────
const getTask = catchAsync(async (req, res) => {
  const task = await Task.findById(req.params.id)
    .populate('assignees', 'name email avatar')
    .populate('assignee',  'name email avatar')
    .populate('createdBy', 'name email')
    .populate('project',   'name color')
    .populate('comments.user', 'name avatar')
    .populate('memberProgress.user', 'name email avatar');

  if (!task) return ApiResponse.notFound(res, 'Task not found');

  if (req.user.role === 'member') {
    const project   = await Project.findById(task.project?._id || task.project);
    const assigned  = isAssignedTo(task, req.user._id);
    const isMember  = project?.isMember(req.user._id);
    if (!assigned && !isMember) return ApiResponse.forbidden(res, 'Access denied.');
  }

  return ApiResponse.success(res, { task });
});

// ─── PATCH /api/v1/tasks/:id ─────────────────────────────────────────────────
// Admin: full update
// Member: update their own memberProgress (status + description)
const updateTask = catchAsync(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return ApiResponse.notFound(res, 'Task not found');

  if (req.user.role === 'member') {
    if (!isAssignedTo(task, req.user._id)) {
      return ApiResponse.forbidden(res, 'You can only update tasks assigned to you.');
    }

    const { status, description } = req.body;
    const uid = req.user._id.toString();

    // Find or create this member's progress entry
    let entry = task.memberProgress.find((p) => (p.user?._id || p.user).toString() === uid);
    if (!entry) {
      task.memberProgress.push({ user: req.user._id, status: status || 'todo', description: description || '' });
    } else {
      if (status      !== undefined) entry.status      = status;
      if (description !== undefined) entry.description = description;
      entry.updatedAt = new Date();
    }

    // Derive overall task status from member progresses
    const statuses = task.memberProgress.map((p) => p.status);
    if (statuses.every((s) => s === 'done'))         task.status = 'done';
    else if (statuses.some((s) => s === 'review'))   task.status = 'review';
    else if (statuses.some((s) => s === 'in-progress')) task.status = 'in-progress';

    await task.save();
  } else {
    // Admin full update
    const { title, description, assignees, priority, status, dueDate, tags, order } = req.body;
    if (title       !== undefined) task.title       = title;
    if (description !== undefined) task.description = description;
    if (priority    !== undefined) task.priority    = priority;
    if (status      !== undefined) task.status      = status;
    if (dueDate     !== undefined) task.dueDate     = dueDate || null;
    if (tags        !== undefined) task.tags        = tags;
    if (order       !== undefined) task.order       = order;
    if (assignees   !== undefined) {
      task.assignees = assignees;
      task.assignee  = assignees[0] || null;
      // Ensure all new assignees have a memberProgress entry
      for (const uid of assignees) {
        const exists = task.memberProgress.some((p) => (p.user?._id || p.user).toString() === uid.toString());
        if (!exists) task.memberProgress.push({ user: uid, status: 'todo', description: '' });
      }
      // Auto-add to project members
      const project = await Project.findById(task.project);
      if (project) {
        let changed = false;
        for (const uid of assignees) {
          const already = project.members.some((m) => m.user.toString() === uid.toString());
          if (!already) { project.members.push({ user: uid, role: 'member' }); changed = true; }
        }
        if (changed) await project.save();
      }
    }
    await task.save();
  }

  await task.populate([
    { path: 'assignees', select: 'name email avatar' },
    { path: 'assignee',  select: 'name email avatar' },
    { path: 'createdBy', select: 'name email' },
    { path: 'memberProgress.user', select: 'name email avatar' },
  ]);

  return ApiResponse.success(res, { task }, 'Task updated');
});

// ─── DELETE /api/v1/tasks/:id ────────────────────────────────────────────────
const deleteTask = catchAsync(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return ApiResponse.notFound(res, 'Task not found');
  await task.deleteOne();
  return ApiResponse.success(res, null, 'Task deleted');
});

// ─── POST /api/v1/tasks/:id/comments ────────────────────────────────────────
const addComment = catchAsync(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return ApiResponse.notFound(res, 'Task not found');

  if (req.user.role === 'member') {
    const project  = await Project.findById(task.project);
    const assigned = isAssignedTo(task, req.user._id);
    const isMem    = project?.isMember(req.user._id);
    if (!assigned && !isMem) return ApiResponse.forbidden(res, 'Access denied.');
  }

  task.comments.push({ user: req.user._id, text: req.body.text });
  await task.save();
  await task.populate('comments.user', 'name avatar');
  return ApiResponse.success(res, { comments: task.comments }, 'Comment added');
});

// ─── DELETE /api/v1/tasks/:id/comments/:commentId ───────────────────────────
const deleteComment = catchAsync(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return ApiResponse.notFound(res, 'Task not found');
  const comment = task.comments.id(req.params.commentId);
  if (!comment) return ApiResponse.notFound(res, 'Comment not found');
  if (comment.user.toString() !== req.user._id.toString() && req.user.role !== 'admin')
    return ApiResponse.forbidden(res, 'You can only delete your own comments');
  comment.deleteOne();
  await task.save();
  return ApiResponse.success(res, null, 'Comment deleted');
});

module.exports = {
  getTasksByProject, getMyTasks, getDashboardStats, getMemberProgressReport,
  createTask, getTask, updateTask, deleteTask,
  addComment, deleteComment,
};
