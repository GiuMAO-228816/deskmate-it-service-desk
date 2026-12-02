'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { api, formatRelative } from '@/src/lib/api';
import { PriorityPill, Spinner, StatusPill, EmptyState } from '@/src/components/ui';
import {
  TICKET_STATUS_LABEL,
  type TicketDetail,
  type TicketStatus,
  type TicketSla,
  type TicketSummary,
  type User,
} from '@/src/lib/types';

const FILTERS: { value: '' | TicketStatus; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'PENDING', label: '待受理' },
  { value: 'ASSIGNED', label: '已分派' },
  { value: 'PROCESSING', label: '处理中' },
  { value: 'WAITING_USER', label: '等待员工' },
  { value: 'RESOLVED', label: '已解决' },
  { value: 'CLOSED', label: '已关闭' },
];

const NEXT_STATUS: Record<TicketStatus, TicketStatus[]> = {
  PENDING: ['ASSIGNED', 'PROCESSING', 'CLOSED'],
  ASSIGNED: ['PROCESSING', 'WAITING_USER', 'RESOLVED'],
  PROCESSING: ['WAITING_USER', 'RESOLVED'],
  WAITING_USER: ['PROCESSING', 'RESOLVED'],
  RESOLVED: ['CLOSED', 'PROCESSING'],
  CLOSED: [],
};

const QUEUES = [
  { id: '', label: '全部队列' },
  { id: 'unassigned', label: '未分派' },
  { id: 'due_soon', label: '临期' },
  { id: 'overdue', label: '已超时' },
  { id: 'approval', label: '待审批' },
];

const SLA_LABEL: Record<TicketSla, string> = {
  overdue: '未响应 · 已超时',
  due_soon: '待响应 · 临期',
  responded: '已按时响应',
  responded_late: '已响应 · 超时',
  within: '待响应',
  ended: '已结束',
};

function SlaPill({ state }: { state: TicketSla }) {
  const tone =
    state === 'overdue' || state === 'responded_late'
      ? 'bg-danger-soft text-danger'
      : state === 'due_soon'
        ? 'bg-warn-soft text-warn'
        : state === 'responded'
          ? 'bg-success-soft text-success'
          : 'bg-slate-100 text-muted';
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}>
      {SLA_LABEL[state]}
    </span>
  );
}

function time(input: string) {
  return new Date(input).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}

function ticketNextStep(ticket: TicketDetail) {
  switch (ticket.status) {
    case 'WAITING_USER':
      return { owner: '提单员工', action: ticket.waitingFor || '请补充信息后由 IT 继续处理。' };
    case 'RESOLVED':
      return { owner: '提单员工', action: '请确认处理结果，或说明仍未解决的问题。' };
    case 'CLOSED':
      return { owner: '处理已结束', action: '如果同一问题再次出现，可以申请重开。' };
    default:
      if (ticket.approvalStatus === 'pending')
        return { owner: '管理员', action: '审核申请对象与用途，记录审批意见。' };
      if (!ticket.assignee) return { owner: ticket.supportTeam, action: '等待受理和分派。' };
      return {
        owner: ticket.assignee.name,
        action: '继续排查并更新进展，或在找到解决方案后提交处理结论。',
      };
  }
}

export function TicketsView({
  user,
  initialActiveId = null,
}: {
  user: User;
  initialActiveId?: string | null;
}) {
  const isStaff = user.role === 'IT_AGENT' || user.role === 'ADMIN';
  const [items, setItems] = useState<TicketSummary[]>([]);
  const [queue, setQueue] = useState('');
  const [queueCounts, setQueueCounts] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [filteredCount, setFilteredCount] = useState(0);
  const listRequest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<'' | TicketStatus>('');
  const [keyword, setKeyword] = useState('');
  const [activeId, setActiveId] = useState<string | null>(initialActiveId);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [noteVisibility, setNoteVisibility] = useState<'public' | 'internal'>('public');
  const [assignees, setAssignees] = useState<
    { id: string; name: string; role: User['role']; department: string | null }[]
  >([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [assignHint, setAssignHint] = useState('');

  const load = useCallback(async () => {
    const request = ++listRequest.current;
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (status) query.set('status', status);
      if (keyword.trim()) query.set('keyword', keyword.trim());
      if (onlyMine) query.set('mine', 'true');
      if (queue) query.set('queue', queue);
      query.set('page', String(page));
      const result = await api<{
        items: TicketSummary[];
        counts: Record<string, number>;
        queueCounts: Record<string, number>;
        total: number;
      }>(`/tickets?${query.toString()}`);
      if (request !== listRequest.current) return;
      setItems(result.items);
      setFilteredCount(result.total);
      setQueueCounts(result.queueCounts);
      setCounts(result.counts);
      setActiveId((current) => {
        if (
          current &&
          (current === initialActiveId || result.items.some((item) => item.id === current))
        )
          return current;
        return result.items[0]?.id || null;
      });
    } catch (reason) {
      if (request === listRequest.current)
        setError(reason instanceof Error ? reason.message : '工单加载失败');
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [initialActiveId, keyword, onlyMine, page, queue, status]);

  useEffect(() => {
    if (!isStaff) return;
    api<{ id: string; name: string; role: User['role']; department: string | null }[]>(
      '/tickets/assignees',
    )
      .then(setAssignees)
      .catch(() => setAssignees([]));
  }, [isStaff]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetail(null);
    setNote('');
    setFile(null);
    setFileInputKey((key) => key + 1);
    setAssignHint('');
    setAssigneeId('');
    setAssignNote('');
    setDetailLoading(true);
    api<TicketDetail>(`/tickets/${activeId}`, { signal: controller.signal })
      .then(setDetail)
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '工单详情加载失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [activeId]);

  const totalLabel = useMemo(() => {
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    return total ? `${total} 个工单` : '暂无工单';
  }, [counts]);

  async function update(path: string, method: 'PATCH' | 'POST', payload: object | FormData) {
    if (!detail || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await api<TicketDetail>(`/tickets/${detail.id}/${path}`, {
        method,
        body: payload instanceof FormData ? payload : JSON.stringify(payload),
      });
      setDetail(updated);
      setNote('');
      setFile(null);
      setFileInputKey((key) => key + 1);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '工单更新失败');
    } finally {
      setBusy(false);
    }
  }

  function changeStatus(next: TicketStatus) {
    if (next) void update('status', 'PATCH', { status: next, note });
  }

  function addNote() {
    if (!note.trim()) return;
    const body = new FormData();
    body.set('content', note.trim());
    if (detail?.canHandle) body.set('visibility', noteVisibility);
    if (file) body.set('file', file);
    void update('events', 'POST', body);
  }

  const nextStep = detail ? ticketNextStep(detail) : null;
  const ongoing = !!detail && !['RESOLVED', 'CLOSED'].includes(detail.status);

  async function assign() {
    if (!detail || !assigneeId || busy) return;
    const already = detail.assignee?.id === assigneeId;
    setAssigning(true);
    setError('');
    try {
      const updated = await api<TicketDetail | null>(`/tickets/${detail.id}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({ assigneeId, note: assignNote.trim() || undefined }),
      });
      setDetail(updated);
      setAssignHint(
        already
          ? '该同事已是当前负责人'
          : `负责人已更新为 ${updated?.assignee?.name || '所选同事'}`,
      );
      setAssigneeId('');
      setAssignNote('');
      if (!updated) setActiveId(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '转派失败');
    } finally {
      setAssigning(false);
    }
  }

  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-bold">{isStaff ? '工单队列' : '我的工单'}</h1>
          <p className="mt-1 text-[11.5px] text-muted">
            {isStaff ? '查看、分派并处理员工 IT 请求' : '查看本人请求的处理进度与 IT 回复'}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted">
          <span>{totalLabel}</span>
          {!isStaff ? (
            <Link href="/help" className="rounded-lg bg-brand px-3 py-2 font-bold text-white">
              新建工单
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 hover:text-ink"
          >
            <RefreshCw size={12} />
            刷新
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
          {error}
        </p>
      ) : null}

      {isStaff ? (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {QUEUES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={queue === item.id}
              disabled={busy || assigning}
              onClick={() => {
                setPage(1);
                setQueue(item.id);
                setStatus('');
                setOnlyMine(false);
              }}
              className={`rounded-xl border px-3 py-2.5 text-left text-[12px] ${queue === item.id ? 'border-brand bg-brand-soft font-bold text-brand' : 'border-line bg-white hover:border-brand-line'}`}
            >
              <span className="block">{item.label}</span>
              {item.id ? (
                <span className="mt-1 block text-[20px] font-bold">
                  {queueCounts[item.id] ?? 0}
                </span>
              ) : (
                <span className="mt-1 block text-[20px] font-bold">
                  {Object.values(counts).reduce((sum, value) => sum + value, 0)}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
        <section className="flex max-h-[calc(100vh-220px)] min-h-[520px] flex-col rounded-[14px] border border-line bg-white p-4">
          <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-[#f7f9fa] px-3">
            <Search size={13} className="text-muted" />
            <input
              value={keyword}
              onChange={(event) => {
                setPage(1);
                setKeyword(event.target.value);
              }}
              aria-label="搜索工单"
              placeholder="按编号、标题搜索"
              maxLength={100}
              className="h-full flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted"
            />
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {FILTERS.map((filter) => (
              <button
                key={filter.label}
                type="button"
                onClick={() => {
                  setPage(1);
                  setStatus(filter.value);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                  status === filter.value
                    ? 'bg-brand-soft font-bold text-brand'
                    : 'bg-[#f7f9fa] text-muted hover:text-ink'
                }`}
              >
                {filter.label}
                {filter.value && counts[filter.value] ? ` ${counts[filter.value]}` : ''}
              </button>
            ))}
            {isStaff ? (
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setOnlyMine((current) => !current);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                  onlyMine
                    ? 'bg-brand-soft font-bold text-brand'
                    : 'bg-[#f7f9fa] text-muted hover:text-ink'
                }`}
              >
                只看我的
              </button>
            ) : null}
          </div>
          <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
            {loading ? (
              <div className="py-8 text-center">
                <Spinner label="加载工单" />
              </div>
            ) : items.length ? (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setError('');
                    setActiveId(item.id);
                  }}
                  disabled={busy || assigning}
                  className={`w-full rounded-[10px] border px-3 py-2.5 text-left transition ${
                    item.id === activeId
                      ? 'border-[#d0dbfa] bg-brand-soft'
                      : 'border-transparent hover:bg-[#f7f9fa]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] font-bold text-brand">{item.ticketNo}</span>
                    <span className="text-[10px] text-muted">· {item.category}</span>
                    <span className="ml-auto">
                      <PriorityPill priority={item.priority} />
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-[12.5px] font-bold">{item.title}</p>
                  <p className="mt-1 text-[10.5px] text-muted">
                    {item.requester} · {TICKET_STATUS_LABEL[item.status]} ·{' '}
                    {formatRelative(item.createdAt)}
                    {isStaff ? ` · ${item.assignee || '未分派'}` : ''}
                  </p>
                  {isStaff && item.sla && item.responseDueAt ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <SlaPill state={item.sla} />
                      <span className="text-[10px] text-muted">
                        首次响应截止 {time(item.responseDueAt)}
                      </span>
                    </div>
                  ) : null}
                </button>
              ))
            ) : (
              <EmptyState
                title="没有符合条件的工单"
                hint="调整筛选条件，或先在对话中生成工单草稿。"
              />
            )}
          </div>
          {filteredCount > 30 ? (
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[11px]">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
                className="text-brand disabled:text-muted"
              >
                上一页
              </button>
              <span className="text-muted">
                第 {page} / {Math.ceil(filteredCount / 30)} 页
              </span>
              <button
                type="button"
                disabled={page * 30 >= filteredCount || loading}
                onClick={() => setPage((current) => current + 1)}
                className="text-brand disabled:text-muted"
              >
                下一页
              </button>
            </div>
          ) : null}
        </section>

        <section className="min-h-[520px] rounded-[14px] border border-line bg-white p-6">
          {detailLoading ? (
            <div className="py-16 text-center">
              <Spinner label="加载工单详情" />
            </div>
          ) : detail ? (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-[17px] font-bold">{detail.title}</h2>
                  <p className="mt-1.5 text-[11px] text-muted">
                    {detail.ticketNo} · {detail.requester.name} ·{' '}
                    {detail.requester.department || '未分配部门'} · 创建于{' '}
                    {new Date(detail.createdAt).toLocaleString('zh-CN')}
                  </p>
                </div>
                <StatusPill status={detail.status} />
              </div>

              {nextStep ? (
                <div className="mt-4 rounded-xl border border-brand-line bg-brand-soft/60 p-4 text-[12px]">
                  <p className="font-bold text-brand">当前负责 · {nextStep.owner}</p>
                  <p className="mt-1 leading-6">{nextStep.action}</p>
                  {detail.resolution ? (
                    <p className="mt-2 border-t border-brand-line pt-2">
                      <strong>处理结论　</strong>
                      {detail.resolution}
                    </p>
                  ) : null}
                  {detail.responseDueAt && detail.sla ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <SlaPill state={detail.sla} /> 首次响应截止 {time(detail.responseDueAt)}
                      {detail.firstRespondedAt
                        ? ` · 实际响应 ${time(detail.firstRespondedAt)}`
                        : ''}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-4 border-t border-[#eef1f6] pt-4">
                <p className="text-[11px] font-bold text-muted">员工描述</p>
                <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-6">
                  {detail.description}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 rounded-[10px] bg-[#f8fafc] p-4 text-[11.5px]">
                <p>
                  <span className="text-muted">类别　</span>
                  {detail.category}
                </p>
                <p>
                  <span className="text-muted">优先级　</span>
                  <PriorityPill priority={detail.priority} />
                </p>
                <p>
                  <span className="text-muted">影响范围　</span>
                  {detail.impact}
                </p>
                <p>
                  <span className="text-muted">处理人　</span>
                  {detail.assignee?.name || '待分派'} · {detail.supportTeam}
                </p>
                <p className="col-span-2">
                  <span className="text-muted">联系方式　</span>
                  {detail.contact}
                </p>
              </div>

              {detail.requestDetails ? (
                <div className="mt-3 rounded-xl border border-line p-3 text-[12px]">
                  <p>
                    <strong>
                      {detail.requestType === 'access' ? '权限申请' : '软件安装申请'}　
                    </strong>
                    {detail.requestDetails.target}
                  </p>
                  <p className="mt-1 text-muted">业务用途　{detail.requestDetails.purpose}</p>
                  {detail.approvalStatus ? (
                    <p className="mt-1 font-bold text-brand">
                      审批状态　
                      {
                        { pending: '待审批', approved: '已通过', rejected: '已拒绝' }[
                          detail.approvalStatus
                        ]
                      }
                    </p>
                  ) : null}
                </div>
              ) : null}

              {detail.canHandle && ongoing ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[10px] border border-line bg-[#fbfcfc] p-3">
                  <span className="text-[11px] font-bold text-muted">
                    {detail.assignee ? '转派' : '指派'}
                  </span>
                  <select
                    value={assigneeId}
                    onChange={(event) => {
                      setAssigneeId(event.target.value);
                      setAssignHint('');
                    }}
                    className="h-8 rounded-lg border border-line bg-white px-2 text-[11px]"
                  >
                    <option value="">选择 IT 同事…</option>
                    {assignees.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                        {person.department ? `（${person.department}）` : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    value={assignNote}
                    onChange={(event) => setAssignNote(event.target.value)}
                    maxLength={200}
                    placeholder="跨组转派必填原因"
                    className="h-8 min-w-[140px] flex-1 rounded-lg border border-line px-2 text-[11px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void assign()}
                    disabled={!assigneeId || assigning || busy}
                    className="h-8 rounded-lg bg-brand px-3 text-[11px] font-bold text-white disabled:opacity-40"
                  >
                    {assigning ? '处理中…' : detail.assignee ? '确认转派' : '确认指派'}
                  </button>
                  {assignHint ? (
                    <span className="text-[10.5px] text-success">{assignHint}</span>
                  ) : null}
                </div>
              ) : null}

              <p className="mt-5 text-[11px] font-bold text-muted">处理时间线</p>
              <div className="mt-2 space-y-2.5 border-l border-[#e5eaf1] pl-4">
                {detail.events.map((event) => (
                  <div key={event.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-brand" />
                    <p className="text-[11.5px]">
                      <span className="text-muted">
                        {new Date(event.createdAt).toLocaleString('zh-CN')} · {event.actor}
                        {event.visibility === 'internal' ? '（内部备注）' : ''}：
                      </span>
                      <span className="ml-1">{event.content}</span>
                    </p>
                    {event.attachments.map((attachment) => (
                      <a
                        key={attachment.id}
                        href={`/api/v1/tickets/${detail.id}/attachments/${attachment.id}`}
                        download
                        className="mt-1 block break-all text-[11px] font-bold text-brand hover:underline"
                      >
                        下载 {attachment.name}（{Math.ceil(attachment.sizeBytes / 1024)} KB）
                      </a>
                    ))}
                  </div>
                ))}
              </div>

              {ongoing ||
              detail.isRequester ||
              (detail.canHandle && detail.status === 'RESOLVED') ? (
                <div className="mt-5 rounded-[10px] border border-line bg-[#fbfcfc] p-4">
                  <label className="block text-[11.5px] font-bold">
                    {ongoing
                      ? detail.canHandle
                        ? '添加处理记录'
                        : '补充信息给 IT 支持'
                      : '补充重开原因（确认关闭时选填）'}
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      rows={3}
                      maxLength={1000}
                      placeholder={
                        ongoing
                          ? '填写排查结果、需要补充的信息或处理结论…'
                          : '说明什么时候、怎样再次遇到了问题…'
                      }
                      className="focus-ring mt-2 w-full resize-y rounded-lg border border-line px-3 py-2 text-[12px] font-normal"
                    />
                  </label>
                  {ongoing ? (
                    <label className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      附件（选填，最大 5 MB）
                      <input
                        key={fileInputKey}
                        type="file"
                        accept=".png,.jpg,.jpeg,.pdf,.txt,.log"
                        onChange={(event) => setFile(event.target.files?.[0] || null)}
                        className="max-w-full file:mr-2 file:rounded-md file:border-0 file:bg-brand-soft file:px-2 file:py-1 file:text-brand"
                      />
                    </label>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {detail.canHandle && ongoing ? (
                      <select
                        aria-label="记录可见范围"
                        value={noteVisibility}
                        onChange={(event) =>
                          setNoteVisibility(event.target.value as 'public' | 'internal')
                        }
                        className="h-8 rounded-lg border border-line bg-white px-2 text-[11px]"
                      >
                        <option value="public">员工可见</option>
                        <option value="internal">内部备注</option>
                      </select>
                    ) : null}
                    {ongoing ? (
                      <button
                        type="button"
                        onClick={addNote}
                        disabled={busy || assigning || !note.trim()}
                        className="h-8 rounded-lg bg-brand px-3 text-[11px] font-bold text-white disabled:opacity-40"
                      >
                        {busy ? '正在更新…' : '发送更新'}
                      </button>
                    ) : null}
                    {detail.canHandle && NEXT_STATUS[detail.status].length ? (
                      <select
                        aria-label="变更状态"
                        value=""
                        disabled={busy || assigning}
                        onChange={(event) => changeStatus(event.target.value as TicketStatus)}
                        className="h-8 rounded-lg border border-line bg-white px-2 text-[11px]"
                      >
                        <option value="">变更状态…</option>
                        {NEXT_STATUS[detail.status].map((next) => (
                          <option key={next} value={next}>
                            {TICKET_STATUS_LABEL[next]}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {detail.isRequester && !ongoing ? (
                      <>
                        {detail.status === 'RESOLVED' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void update('employee-action', 'POST', { action: 'close' })
                            }
                            className="rounded-lg bg-brand px-3 py-2 text-[11px] font-bold text-white disabled:opacity-40"
                          >
                            确认解决并关闭
                          </button>
                        ) : null}
                        {detail.approvalStatus !== 'rejected' ? (
                          <button
                            type="button"
                            disabled={busy || !note.trim()}
                            onClick={() =>
                              void update('employee-action', 'POST', {
                                action: 'reopen',
                                reason: note,
                              })
                            }
                            className="rounded-lg border border-brand-line bg-white px-3 py-2 text-[11px] font-bold text-brand disabled:opacity-40"
                          >
                            申请重开
                          </button>
                        ) : (
                          <Link href="/help" className="text-[11px] font-bold text-brand">
                            重新申请权限
                          </Link>
                        )}
                      </>
                    ) : null}
                    {user.role === 'ADMIN' &&
                    !detail.isRequester &&
                    ongoing &&
                    detail.approvalStatus === 'pending' ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || note.trim().length < 2}
                          onClick={() =>
                            void update('approval', 'POST', { approved: true, reason: note })
                          }
                          className="rounded-lg bg-success-soft px-3 py-2 text-[11px] font-bold text-success disabled:opacity-40"
                        >
                          审批通过
                        </button>
                        <button
                          type="button"
                          disabled={busy || note.trim().length < 2}
                          onClick={() =>
                            void update('approval', 'POST', { approved: false, reason: note })
                          }
                          className="rounded-lg bg-danger-soft px-3 py-2 text-[11px] font-bold text-danger disabled:opacity-40"
                        >
                          审批拒绝
                        </button>
                        <span className="text-[10px] text-muted">请先填写审批意见</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState title="选择左侧工单查看详情" />
          )}
        </section>
      </div>
    </div>
  );
}
