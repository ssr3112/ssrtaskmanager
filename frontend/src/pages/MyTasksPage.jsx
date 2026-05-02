import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { tasksApi } from '@/api/tasks.api';
import { useAuth } from '@/contexts/AuthContext';
import { PageSpinner } from '@/components/common/Spinner';
import EmptyState from '@/components/common/EmptyState';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Avatar from '@/components/common/Avatar';
import { StatusBadge, PriorityBadge } from '@/components/common/StatusBadge';
import Modal from '@/components/common/Modal';
import Select from '@/components/common/Select';
import Spinner from '@/components/common/Spinner';
import TaskDetailModal from '@/components/tasks/TaskDetailModal';
import { STATUS_OPTIONS, PRIORITY_OPTIONS, formatDate, extractError } from '@/utils/helpers';
import toast from 'react-hot-toast';

// ── Member progress update modal ─────────────────────────────────────────────
function MemberProgressModal({ open, onClose, task, currentUserId }) {
  const qc = useQueryClient();

  // Find this member's current progress
  const myProgress = (task?.memberProgress || []).find(
    (p) => (p.user?._id || p.user)?.toString() === currentUserId?.toString()
  );

  const [status, setStatus]           = useState(myProgress?.status      || 'todo');
  const [description, setDescription] = useState(myProgress?.description || '');

  // Reset when task changes
  useState(() => {
    if (task) {
      setStatus(myProgress?.status || task?.status || 'todo');
      setDescription(myProgress?.description || '');
    }
  });

  const mutation = useMutation({
    mutationFn: () => tasksApi.update(task._id, { status, description }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] });
      toast.success('Progress updated!');
      onClose();
    },
    onError: (err) => toast.error(extractError(err)),
  });

  if (!task) return null;

  return (
    <Modal open={open} onClose={onClose} title="Update My Progress" size="md">
      {/* Task info */}
      <div className="bg-gray-50 rounded-xl p-4 mb-5">
        <div className="flex items-start justify-between gap-3 mb-2">
          <p className="text-sm font-semibold text-gray-900">{task.title}</p>
          <PriorityBadge priority={task.priority} />
        </div>
        {task.description && (
          <p className="text-xs text-gray-500 mb-2 line-clamp-2">{task.description}</p>
        )}
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <span>📁 {task.project?.name}</span>
          {task.dueDate && (
            <span className={task.isOverdue ? 'text-red-500 font-medium' : ''}>
              📅 {formatDate(task.dueDate)}
            </span>
          )}
        </div>
      </div>

      {/* Other members' progress (read-only) */}
      {task.memberProgress?.filter(
        (p) => (p.user?._id || p.user)?.toString() !== currentUserId?.toString()
      ).length > 0 && (
        <div className="mb-5">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
            Teammates' Progress
          </p>
          <div className="space-y-2">
            {task.memberProgress
              .filter((p) => (p.user?._id || p.user)?.toString() !== currentUserId?.toString())
              .map((p, i) => (
                <div key={i} className="flex items-start gap-2.5 p-3 bg-gray-50 rounded-lg">
                  <Avatar name={p.user?.name || '?'} size="xs" className="mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-medium text-gray-700">{p.user?.name}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    {p.description && (
                      <p className="text-xs text-gray-500">{p.description}</p>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* My progress update */}
      <div className="space-y-3">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">My Progress Update</p>
        <Select
          label="My Status"
          id="mp-status"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />
        <div>
          <label className="label" htmlFor="mp-desc">
            Progress Note
            <span className="font-normal text-gray-400 ml-1">(shown to admin)</span>
          </label>
          <textarea
            id="mp-desc" rows={4}
            className="input resize-none"
            placeholder="Describe what you've done, any blockers, or next steps..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
          />
          <p className="text-xs text-gray-400 mt-1">{description.length}/2000</p>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-4 border-t border-gray-100 mt-4">
        <button className="btn-secondary btn" onClick={onClose}>Cancel</button>
        <button className="btn-primary btn" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
          {mutation.isPending ? <Spinner size="sm" /> : 'Submit Progress'}
        </button>
      </div>
    </Modal>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────
export default function MyTasksPage() {
  const { user, isAdmin } = useAuth();
  const qc = useQueryClient();

  const [statusFilter,   setStatusFilter]   = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [progressTask,   setProgressTask]   = useState(null);
  const [viewTaskId,     setViewTaskId]     = useState(null);
  const [deleteTask,     setDeleteTask]     = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['my-tasks', statusFilter, priorityFilter],
    queryFn: () =>
      tasksApi.getMyTasks({
        ...(statusFilter   && { status:   statusFilter }),
        ...(priorityFilter && { priority: priorityFilter }),
      }).then((r) => r.data.data.tasks),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => tasksApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] });
      toast.success('Task deleted');
      setDeleteTask(null);
    },
    onError: (err) => toast.error(extractError(err)),
  });

  const tasks = data || [];
  const overdueCount = tasks.filter((t) => t.isOverdue).length;

  if (isLoading) return <PageSpinner />;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{isAdmin ? 'All Tasks' : 'My Tasks'}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {tasks.length} tasks
            {overdueCount > 0 && <span className="text-red-500 ml-1.5">· {overdueCount} overdue</span>}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-5">
        <select className="input text-sm w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className="input text-sm w-36" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
          <option value="">All priorities</option>
          {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {(statusFilter || priorityFilter) && (
          <button className="btn-ghost btn btn-sm text-xs" onClick={() => { setStatusFilter(''); setPriorityFilter(''); }}>
            Clear filters
          </button>
        )}
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon="🎉" title={statusFilter || priorityFilter ? 'No matching tasks' : 'No tasks assigned to you'}
          description="Tasks assigned to you will appear here." />
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => {
            // Find this user's progress
            const myProgress = (task.memberProgress || []).find(
              (p) => (p.user?._id || p.user)?.toString() === user?._id?.toString()
            );

            return (
              <div key={task._id}
                className="card p-4 hover:shadow-md transition-shadow">
                <div className="flex items-start justify-between gap-3">
                  {/* Left: task info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <button
                        onClick={() => setViewTaskId(task._id)}
                        className="text-sm font-semibold text-gray-900 hover:text-brand-600 text-left">
                        {task.title}
                      </button>
                      {task.isOverdue && <span className="badge badge-overdue text-[10px]">Overdue</span>}
                    </div>

                    {/* Project + due */}
                    <div className="flex items-center gap-3 text-xs text-gray-400 mb-2">
                      {task.project && (
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full inline-block"
                            style={{ background: task.project.color || '#888' }} />
                          {task.project.name}
                        </span>
                      )}
                      {task.dueDate && (
                        <span className={task.isOverdue ? 'text-red-500 font-medium' : ''}>
                          Due {formatDate(task.dueDate)}
                        </span>
                      )}
                    </div>

                    {/* Assignees */}
                    {(task.assignees?.length > 0 || task.assignee) && (
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className="text-xs text-gray-400">Assigned:</span>
                        <div className="flex -space-x-1">
                          {(task.assignees?.length ? task.assignees : [task.assignee]).map((a, i) => (
                            <Avatar key={i} name={a?.name || '?'} size="xs" className="ring-1 ring-white" />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* My current progress */}
                    {myProgress && (
                      <div className="mt-2 p-2.5 bg-blue-50 rounded-lg border border-blue-100">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-medium text-blue-700">My progress:</span>
                          <StatusBadge status={myProgress.status} />
                        </div>
                        {myProgress.description && (
                          <p className="text-xs text-gray-600 line-clamp-2">{myProgress.description}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right: badges + actions */}
                  <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    <div className="flex items-center gap-1.5">
                      <PriorityBadge priority={task.priority} />
                      <StatusBadge status={task.status} />
                    </div>

                    <div className="flex gap-1.5">
                      {/* Member: update progress button */}
                      {!isAdmin && (
                        <button
                          onClick={() => setProgressTask(task)}
                          className="btn-primary btn btn-sm text-xs"
                        >
                          {myProgress ? '✏️ Update Progress' : '📝 Add Progress'}
                        </button>
                      )}
                      <button onClick={() => setViewTaskId(task._id)}
                        className="btn-secondary btn btn-sm text-xs">
                        View
                      </button>
                      {isAdmin && (
                        <button onClick={() => setDeleteTask(task)}
                          className="btn-ghost btn btn-sm text-xs text-red-400 hover:text-red-600 hover:bg-red-50">
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Member progress modal */}
      <MemberProgressModal
        open={Boolean(progressTask)}
        onClose={() => setProgressTask(null)}
        task={progressTask}
        currentUserId={user?._id}
      />

      <TaskDetailModal
        open={Boolean(viewTaskId)}
        onClose={() => setViewTaskId(null)}
        taskId={viewTaskId}
      />

      <ConfirmDialog
        open={Boolean(deleteTask)}
        onClose={() => setDeleteTask(null)}
        onConfirm={() => deleteMutation.mutate(deleteTask?._id)}
        loading={deleteMutation.isPending}
        title="Delete Task"
        message={`Delete "${deleteTask?.title}"?`}
        confirmLabel="Delete"
      />
    </div>
  );
}
