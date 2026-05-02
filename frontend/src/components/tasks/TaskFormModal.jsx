import { useState, useEffect } from 'react';
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import Modal from '@/components/common/Modal';
import Input from '@/components/common/Input';
import Select from '@/components/common/Select';
import Spinner from '@/components/common/Spinner';
import Avatar from '@/components/common/Avatar';
import { tasksApi } from '@/api/tasks.api';
import { projectsApi } from '@/api/projects.api';
import { STATUS_OPTIONS, PRIORITY_OPTIONS, extractError } from '@/utils/helpers';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';

export default function TaskFormModal({ open, onClose, task = null, projectId }) {
  const { isAdmin, user } = useAuth();
  const qc = useQueryClient();
  const isEdit = Boolean(task);
  const memberStatusOnly = !isAdmin && isEdit;

  const [form, setForm] = useState({
    title: '', description: '', priority: 'medium',
    status: 'todo', dueDate: '', tags: '',
  });
  const [selectedAssignees, setSelectedAssignees] = useState([]); // [{ _id, name, email }]
  const [memberSearch, setMemberSearch] = useState('');
  const [errors, setErrors] = useState({});

  const pid = projectId || task?.project?._id || task?.project;

  // Load project members for picker
  const { data: projectMembers = [] } = useQuery({
    queryKey: ['project-members', pid],
    queryFn: () => projectsApi.getMembers(pid).then((r) => r.data.data.members),
    enabled: Boolean(pid) && open && isAdmin,
  });

  const allMembers = projectMembers.map((m) => ({
    _id:   m.user?._id || m.user,
    name:  m.user?.name  || 'Unknown',
    email: m.user?.email || '',
  }));

  useEffect(() => {
    if (!open) return;
    setForm({
      title:       task?.title       || '',
      description: task?.description || '',
      priority:    task?.priority    || 'medium',
      status:      task?.status      || 'todo',
      dueDate:     task?.dueDate ? task.dueDate.slice(0, 10) : '',
      tags:        task?.tags?.join(', ') || '',
    });
    // Pre-populate selected assignees from task
    const existing = (task?.assignees || (task?.assignee ? [task.assignee] : [])).map((a) => ({
      _id:   (a._id || a).toString(),
      name:  a.name  || '',
      email: a.email || '',
    }));
    setSelectedAssignees(existing);
    setMemberSearch('');
    setErrors({});
  }, [open, task]);

  const set = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const toggleAssignee = (member) => {
    setSelectedAssignees((prev) => {
      const exists = prev.some((a) => a._id === member._id.toString());
      if (exists) return prev.filter((a) => a._id !== member._id.toString());
      return [...prev, { _id: member._id.toString(), name: member.name, email: member.email }];
    });
  };

  const isSelected = (memberId) => selectedAssignees.some((a) => a._id === memberId.toString());

  const validate = () => {
    const errs = {};
    if (!memberStatusOnly && form.title.trim().length < 2)
      errs.title = 'Title must be at least 2 characters';
    setErrors(errs);
    return !Object.keys(errs).length;
  };

  const mutation = useMutation({
    mutationFn: (data) => isEdit ? tasksApi.update(task._id, data) : tasksApi.create(pid, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks', pid] });
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] });
      toast.success(isEdit ? 'Task updated!' : 'Task created!');
      onClose();
    },
    onError: (err) => toast.error(extractError(err)),
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (memberStatusOnly) {
      mutation.mutate({ status: form.status });
      return;
    }
    const tags = form.tags ? form.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
    mutation.mutate({
      title: form.title,
      description: form.description,
      assignees: selectedAssignees.map((a) => a._id),
      priority: form.priority,
      status: form.status,
      dueDate: form.dueDate || null,
      tags,
    });
  };

  // ── Member: status-only modal ──────────────────────────────────────────────
  if (memberStatusOnly) {
    return (
      <Modal open={open} onClose={onClose} title="Update Task Status" size="sm">
        <div className="mb-4 p-3 bg-gray-50 rounded-lg">
          <p className="text-xs text-gray-400 mb-0.5">Task</p>
          <p className="text-sm font-medium text-gray-900">{task?.title}</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <Select label="Status" id="ms" options={STATUS_OPTIONS} value={form.status} onChange={set('status')} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-secondary btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary btn" disabled={mutation.isPending}>
              {mutation.isPending ? <Spinner size="sm" /> : 'Update Status'}
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  // ── Admin: full form ───────────────────────────────────────────────────────
  const filteredMembers = allMembers.filter((m) => {
    if (!memberSearch) return true;
    const q = memberSearch.toLowerCase();
    return m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
  });

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit Task' : 'New Task'} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Title */}
        <Input label="Task title *" id="ttitle" value={form.title} onChange={set('title')}
          error={errors.title} placeholder="e.g. Implement login page" autoFocus />

        {/* Description */}
        <div>
          <label className="label" htmlFor="tdesc">Description</label>
          <textarea id="tdesc" rows={3} className="input resize-none"
            placeholder="Add more details..." value={form.description} onChange={set('description')} />
        </div>

        {/* Priority + Status */}
        <div className="grid grid-cols-2 gap-3">
          <Select label="Priority" id="tpri" options={PRIORITY_OPTIONS} value={form.priority} onChange={set('priority')} />
          <Select label="Status"   id="tstat" options={STATUS_OPTIONS}   value={form.status}   onChange={set('status')} />
        </div>

        {/* Due date + Tags */}
        <div className="grid grid-cols-2 gap-3">
          <Input label="Due date" id="tdue" type="date" value={form.dueDate} onChange={set('dueDate')} />
          <Input label="Tags (comma-separated)" id="ttags" value={form.tags} onChange={set('tags')} placeholder="frontend, bug" />
        </div>

        {/* ── Multi-Assignee Picker ───────────────────────────────────────── */}
        <div>
          <label className="label">
            Assignees
            {selectedAssignees.length > 0 && (
              <span className="ml-2 text-xs font-normal text-brand-600">
                {selectedAssignees.length} selected
              </span>
            )}
          </label>

          {/* Selected chips */}
          {selectedAssignees.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {selectedAssignees.map((a) => (
                <span key={a._id}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-brand-50 border border-brand-200 text-brand-700 text-xs rounded-full">
                  <Avatar name={a.name} size="xs" />
                  {a.name}
                  <button type="button" onClick={() => toggleAssignee(a)}
                    className="ml-0.5 text-brand-400 hover:text-red-500 font-bold leading-none">×</button>
                </span>
              ))}
            </div>
          )}

          {/* Search + list */}
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="p-2 border-b border-gray-100">
              <input className="w-full text-sm px-2 py-1 outline-none bg-transparent placeholder-gray-400"
                placeholder="Search members..." value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)} />
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-gray-50">
              {allMembers.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-4">
                  No members in this project yet. Add members first.
                </p>
              )}
              {filteredMembers.map((m) => {
                const selected = isSelected(m._id);
                return (
                  <button key={m._id} type="button"
                    onClick={() => toggleAssignee(m)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors
                      ${selected ? 'bg-brand-50' : 'hover:bg-gray-50'}`}>
                    <Avatar name={m.name} size="xs" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{m.name}</p>
                      <p className="text-xs text-gray-400 truncate">{m.email}</p>
                    </div>
                    <div className={`w-4 h-4 rounded flex items-center justify-center border flex-shrink-0
                      ${selected ? 'bg-brand-600 border-brand-600' : 'border-gray-300'}`}>
                      {selected && (
                        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                  </button>
                );
              })}
              {filteredMembers.length === 0 && allMembers.length > 0 && (
                <p className="text-xs text-gray-400 text-center py-3">No members match "{memberSearch}"</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary btn" disabled={mutation.isPending}>
            {mutation.isPending ? <Spinner size="sm" /> : isEdit ? 'Save changes' : 'Create task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
