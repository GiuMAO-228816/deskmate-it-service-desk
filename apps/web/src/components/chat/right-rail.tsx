'use client';

import Link from 'next/link';
import { formatTime } from '@/src/lib/api';
import { Dot, StatusPill } from '@/src/components/ui';
import type { CatalogItem, RunSummary, TicketSummary } from '@/src/lib/types';

const STATUS_HINT: Record<TicketSummary['status'], string> = {
  PENDING: '等待 IT 受理',
  ASSIGNED: '已分派，等待开始处理',
  PROCESSING: 'IT 支持处理中',
  WAITING_USER: '等待你补充信息',
  RESOLVED: '已解决，等待确认关闭',
  CLOSED: '已关闭',
};

export function RightRail({
  tickets,
  catalog,
  runs,
  isStaff,
  canDiagnose,
  onAsk,
  onDraft,
}: {
  tickets: TicketSummary[];
  catalog: CatalogItem[];
  runs: RunSummary[];
  isStaff: boolean;
  canDiagnose: boolean;
  onAsk: (question: string) => void;
  onDraft: () => void;
}) {
  const latest = isStaff
    ? tickets.find((ticket) => ticket.sla === 'overdue' || ticket.sla === 'due_soon') ||
      tickets.find((ticket) =>
        ['PENDING', 'ASSIGNED', 'PROCESSING', 'WAITING_USER'].includes(ticket.status),
      )
    : tickets.find((ticket) => ticket.status === 'WAITING_USER') ||
      tickets.find((ticket) =>
        ['PROCESSING', 'ASSIGNED', 'PENDING', 'RESOLVED'].includes(ticket.status),
      ) ||
      tickets[0];
  return (
    <aside className="hidden h-full min-h-0 flex-col gap-4 overflow-y-auto xl:flex">
      <section className="rounded-[14px] border border-line bg-white p-5">
        <div className="flex items-baseline justify-between">
          <p className="text-[14px] font-bold">{isStaff ? '待处理工单' : '我的工单进度'}</p>
          <span className="text-[10px] text-muted">{isStaff ? '授权队列' : '本人提交'}</span>
        </div>
        {latest ? (
          <>
            <div className="mt-4 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-bold">{latest.title}</p>
                <p className="mt-1 text-[10px] text-muted">
                  {latest.ticketNo} · {formatTime(latest.createdAt)} 提交
                </p>
              </div>
              <StatusPill status={latest.status} />
            </div>
            <div className="mt-3 border-t border-[#eef1f6] pt-3">
              <p className="flex items-center gap-2 text-[11px]">
                <Dot ok={latest.status !== 'PENDING'} />
                当前状态：{STATUS_HINT[latest.status]}
              </p>
              <p className="mt-1.5 text-[11px] text-muted">
                类别 {latest.category} · 更新于 {formatTime(latest.updatedAt)}
              </p>
              <div className="mt-2.5 flex items-center justify-between">
                <Link
                  href={`/tickets/${latest.id}`}
                  className="text-[11px] font-bold text-brand hover:underline"
                >
                  查看工单详情 →
                </Link>
                <Link href="/tickets" className="text-[11px] text-muted hover:text-ink">
                  全部工单 →
                </Link>
              </div>
            </div>
          </>
        ) : (
          <div className="mt-4">
            <p className="text-[11.5px] text-muted">
              {isStaff ? '当前队列没有待处理工单。' : '还没有提交过工单。'}
            </p>
            <button
              type="button"
              onClick={onDraft}
              className="mt-2 text-[11px] font-bold text-brand hover:underline"
            >
              生成工单草稿 →
            </button>
          </div>
        )}
      </section>

      <section className="rounded-[14px] border border-line bg-white p-5">
        <p className="text-[14px] font-bold">常见 IT 服务</p>
        <p className="mt-1.5 text-[11px] text-muted">选择类别查看指引，或直接在左侧描述问题</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          {catalog.slice(0, 4).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onAsk(`我想了解「${item.name}」的处理流程和申请方式`)}
              className="rounded-[10px] border border-[#e5eafa] bg-[#f8faff] px-3 py-2.5 text-left transition hover:border-brand"
            >
              <p className="truncate text-[12px] font-bold">{item.name}</p>
              <p className="mt-1 truncate text-[10px] text-muted">{item.description}</p>
            </button>
          ))}
        </div>
        {catalog[4] ? (
          <p className="mt-2.5 text-[10.5px] text-muted">
            还有 {catalog.length - 4} 类服务：
            {catalog
              .slice(4)
              .map((item) => item.name)
              .join('、')}
          </p>
        ) : null}
        <Link
          href="/help"
          className="mt-3 inline-block text-[11px] font-bold text-brand hover:underline"
        >
          查看全部服务目录 →
        </Link>
      </section>

      {canDiagnose ? (
        <section className="rounded-[14px] border border-line bg-white p-5">
          <div className="flex items-baseline justify-between">
            <p className="text-[14px] font-bold">近期运行记录</p>
            <Link href="/runs" className="text-[10.5px] text-brand hover:underline">
              全部 →
            </Link>
          </div>
          <div className="mt-3 space-y-2.5">
            {runs.slice(0, 3).map((run) => (
              <div key={run.id} className="flex items-center gap-2 text-[10.5px]">
                <Dot ok={run.status === 'COMPLETED'} />
                <span className="text-muted">{formatTime(run.createdAt)}</span>
                <span className="truncate">
                  {run.model} · {((run.durationMs || 0) / 1000).toFixed(1)}s · 检索{' '}
                  {run.retrievalHits} · 工具 {run.toolCallCount}
                </span>
              </div>
            ))}
            {!runs.length ? <p className="text-[10.5px] text-muted">还没有运行记录</p> : null}
          </div>
        </section>
      ) : null}

      <section className="rounded-[14px] bg-night p-5 text-white">
        <p className="text-[13px] font-bold">安全提醒</p>
        <p className="mt-2 text-[10.5px] leading-5 text-[#d6deed]">
          DeskMate 只提供操作指引和工单协助。
        </p>
        <p className="text-[10.5px] leading-5 text-[#d6deed]">
          权限变更、设备擦除等操作需 IT 人员处理。
        </p>
        <Link href="/help" className="mt-2 inline-block text-[10.5px] text-[#a9b9ff]">
          查看 IT 服务使用说明 ↗
        </Link>
      </section>
    </aside>
  );
}
