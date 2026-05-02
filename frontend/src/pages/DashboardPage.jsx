import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { tasksApi } from '@/api/tasks.api';
import { projectsApi } from '@/api/projects.api';
import { useAuth } from '@/contexts/AuthContext';
import { PageSpinner } from '@/components/common/Spinner';
import { StatusBadge, PriorityBadge } from '@/components/common/StatusBadge';
import Avatar from '@/components/common/Avatar';
import { formatDate } from '@/utils/helpers';

// ── Stat card ────────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, color = 'text-gray-900' }) {
  return (
    <div className="card p-5">
      <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-1">{label}</p>
      <p className={`text-3xl font-bold ${color}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-1">{sub}</p>}
    </div>
  );
}

// ── CSV export helper ────────────────────────────────────────────────────────
function exportCSV(rows) {
  const headers = [
    'Task ID','Task Title','Project','Member ID','Member Name','Member Email',
    'Member Status','Member Note','Updated At','Task Due Date','Priority','Overall Status',
  ];
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.join(','),
    ...rows.map((r) => [
      r.taskId, r.taskTitle, r.project, r.memberId, r.memberName, r.memberEmail,
      r.memberStatus, r.memberNote, r.memberUpdatedAt, r.taskDueDate, r.taskPriority, r.taskOverallStatus,
    ].map(escape).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `member-progress-${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(url);
}

// ── Member Progress Report Table (admin only) ────────────────────────────────
function MemberProgressReport() {
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter,  setStatusFilter]  = useState('');
  const [search,        setSearch]        = useState('');

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => projectsApi.getAll().then((r) => r.data.data.projects),
  });

  const { data: reportData, isLoading } = useQuery({
    queryKey: ['member-progress-report', projectFilter],
    queryFn: () =>
      tasksApi.getMemberProgressReport(projectFilter ? { projectId: projectFilter } : {})
        .then((r) => r.data.data.report),
  });

  const rows = (reportData || []).filter((r) => {
    if (statusFilter && r.memberStatus !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return r.memberName.toLowerCase().includes(q) ||
             r.memberEmail.toLowerCase().includes(q) ||
             r.taskTitle.toLowerCase().includes(q);
    }
    return true;
  });

  const statusColors = {
    'todo':         'bg-gray-100 text-gray-600',
    'in-progress':  'bg-blue-100 text-blue-700',
    'review':       'bg-amber-100 text-amber-700',
    'done':         'bg-green-100 text-green-700',
    'not-updated':  'bg-red-50 text-red-400',
  };

  return (
    <div className="card mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-gray-100">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Member Progress Report</h2>
          <p className="text-xs text-gray-400 mt-0.5">{rows.length} rows — status updates submitted by members</p>
        </div>
        <button
          onClick={() => rows.length && exportCSV(rows)}
          disabled={!rows.length}
          className="btn-secondary btn btn-sm text-xs gap-1.5"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 p-4 border-b border-gray-100 bg-gray-50">
        <input className="input text-xs py-1.5 w-44" placeholder="Search member / task..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input text-xs py-1.5 w-40" value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}>
          <option value="">All projects</option>
          {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <select className="input text-xs py-1.5 w-36" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="todo">To Do</option>
          <option value="in-progress">In Progress</option>
          <option value="review">In Review</option>
          <option value="done">Done</option>
          <option value="not-updated">Not Updated</option>
        </select>
        {(search || projectFilter || statusFilter) && (
          <button className="btn-ghost btn btn-sm text-xs"
            onClick={() => { setSearch(''); setProjectFilter(''); setStatusFilter(''); }}>
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="flex justify-center py-10"><PageSpinner /></div>
      ) : rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-gray-400">
          No progress updates yet. Members need to submit their progress.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                {['Member','Task','Project','Member Status','Progress Note','Due Date','Overall'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((r, i) => (
                <tr key={i} className="hover:bg-gray-50 transition-colors">
                  {/* Member */}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Avatar name={r.memberName} size="xs" />
                      <div>
                        <p className="text-xs font-medium text-gray-900">{r.memberName}</p>
                        <p className="text-[11px] text-gray-400">{r.memberEmail}</p>
                      </div>
                    </div>
                  </td>
                  {/* Task */}
                  <td className="px-4 py-3">
                    <p className="text-xs font-medium text-gray-900 max-w-[160px] truncate" title={r.taskTitle}>
                      {r.taskTitle}
                    </p>
                    <p className="text-[11px] text-gray-400 font-mono">{r.taskId.slice(-6)}</p>
                  </td>
                  {/* Project */}
                  <td className="px-4 py-3">
                    <span className="text-xs text-gray-600">{r.project}</span>
                  </td>
                  {/* Member status */}
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${statusColors[r.memberStatus] || statusColors['not-updated']}`}>
                      {r.memberStatus === 'not-updated' ? 'Not Updated' :
                       r.memberStatus === 'in-progress' ? 'In Progress' :
                       r.memberStatus === 'review'      ? 'In Review'  :
                       r.memberStatus.charAt(0).toUpperCase() + r.memberStatus.slice(1)}
                    </span>
                  </td>
                  {/* Progress note */}
                  <td className="px-4 py-3 max-w-xs">
                    {r.memberNote ? (
                      <p className="text-xs text-gray-700 line-clamp-2" title={r.memberNote}>
                        {r.memberNote}
                      </p>
                    ) : (
                      <span className="text-xs text-gray-300 italic">No note</span>
                    )}
                  </td>
                  {/* Due date */}
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="text-xs text-gray-400">
                      {r.taskDueDate || '—'}
                    </span>
                  </td>
                  {/* Overall task status */}
                  <td className="px-4 py-3">
                    <StatusBadge status={r.taskOverallStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Main Dashboard ───────────────────────────────────────────────────────────
export default function DashboardPage() {
  const { user, isAdmin } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => tasksApi.getDashboardStats().then((r) => r.data.data.stats),
  });

  if (isLoading) return <PageSpinner />;
  if (!data)     return <div className="text-red-500 p-4">Failed to load dashboard.</div>;

  const { totalTasks, myTasks, overdueTasks, statusBreakdown = {}, recentTasks = [] } = data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Good {greeting()}, {user?.name?.split(' ')[0]} 👋</h1>
          <p className="text-sm text-gray-500 mt-0.5">Here's what's happening across your projects</p>
        </div>
        {isAdmin && <Link to="/projects" className="btn-primary btn btn-sm">+ New Project</Link>}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard label="Total Tasks"  value={totalTasks}   sub="across all projects" />
        <StatCard label="My Tasks"     value={myTasks}      sub="assigned to me"       color="text-brand-600" />
        <StatCard label="In Progress"  value={statusBreakdown['in-progress'] || 0} sub="active"  color="text-amber-600" />
        <StatCard label="Overdue"      value={overdueTasks} sub="need attention"
          color={overdueTasks > 0 ? 'text-red-600' : 'text-gray-900'} />
      </div>

      {/* Status bars */}
      <div className="card p-5 mb-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Task Status Overview</h2>
        <div className="grid grid-cols-4 gap-4">
          {[
            { key:'todo',        label:'To Do',       color:'bg-gray-300' },
            { key:'in-progress', label:'In Progress',  color:'bg-blue-400' },
            { key:'review',      label:'In Review',    color:'bg-amber-400' },
            { key:'done',        label:'Done',         color:'bg-green-400' },
          ].map(({ key, label, color }) => {
            const count = statusBreakdown[key] || 0;
            const pct   = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
            return (
              <div key={key}>
                <div className="flex justify-between text-xs text-gray-500 mb-1">
                  <span>{label}</span>
                  <span className="font-semibold text-gray-700">{count}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className={`h-full ${color} rounded-full`} style={{ width:`${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent tasks */}
      <div className="card">
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-gray-700">Recent Tasks</h2>
          <Link to="/my-tasks" className="text-xs text-brand-600 hover:underline">View all →</Link>
        </div>
        <div className="divide-y divide-gray-50">
          {recentTasks.length === 0 && (
            <div className="p-8 text-center text-sm text-gray-400">No tasks yet.</div>
          )}
          {recentTasks.map((task) => {
            const assignees = task.assignees?.length ? task.assignees : (task.assignee ? [task.assignee] : []);
            return (
              <div key={task._id} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className={`text-sm font-medium truncate ${task.isOverdue ? 'text-red-600' : 'text-gray-900'}`}>
                      {task.title}
                    </p>
                    {task.isOverdue && <span className="badge badge-overdue text-[10px]">Overdue</span>}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {task.project && <span className="text-xs text-gray-400">{task.project.name}</span>}
                    {task.dueDate && <span className="text-xs text-gray-400">· {formatDate(task.dueDate)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <PriorityBadge priority={task.priority} />
                  <StatusBadge   status={task.status} />
                  <div className="flex -space-x-1">
                    {assignees.slice(0,3).map((a, i) => (
                      <Avatar key={i} name={a?.name || '?'} size="xs" className="ring-1 ring-white" />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Admin-only: Member Progress Report */}
      {isAdmin && <MemberProgressReport />}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
