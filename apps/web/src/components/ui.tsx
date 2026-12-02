import { Loader2 } from 'lucide-react';
import { TICKET_STATUS_LABEL, type TicketStatus } from '@/src/lib/types';

const STATUS_TONE: Record<TicketStatus, string> = {
  PENDING: 'bg-[#f1f4f9] text-[#5b6880]',
  ASSIGNED: 'bg-brand-soft text-brand',
  PROCESSING: 'bg-warn-soft text-warn',
  WAITING_USER: 'bg-[#fdf2e3] text-[#95611b]',
  RESOLVED: 'bg-success-soft text-success',
  CLOSED: 'bg-[#f1f4f9] text-[#5b6880]',
};

export function StatusPill({ status, className = '' }: { status: TicketStatus; className?: string }) {
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[10.5px] font-bold leading-none ${STATUS_TONE[status]} ${className}`}
    >
      {TICKET_STATUS_LABEL[status]}
    </span>
  );
}

export function PriorityPill({ priority }: { priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' }) {
  const label = { LOW: '低优先', MEDIUM: '中优先', HIGH: '高优先', URGENT: '紧急' }[priority];
  const tone =
    priority === 'URGENT' || priority === 'HIGH'
      ? 'bg-warn-soft text-warn'
      : 'bg-[#f1f4f9] text-[#5b6880]';
  return (
    <span className={`inline-flex h-[21px] items-center rounded-full px-2.5 text-[10px] ${tone}`}>
      {label}
    </span>
  );
}

export function Spinner({ label = '加载中' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-muted">
      <Loader2 size={14} className="animate-spin" />
      {label}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
      <p className="text-[13px] font-bold text-ink">{title}</p>
      {hint ? <p className="max-w-[280px] text-[11.5px] leading-5 text-muted">{hint}</p> : null}
    </div>
  );
}

export function Dot({ ok }: { ok: boolean }) {
  return (
    <span
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-[#22a06b]' : 'bg-[#d59a42]'}`}
    />
  );
}

export function formatBytes(bytes: number) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function statusLabelOfDocument(status: string) {
  return (
    { PENDING: '待索引', PROCESSING: '索引中', READY: '已启用', FAILED: '失败', DISABLED: '已停用' }[
      status
    ] || status
  );
}
