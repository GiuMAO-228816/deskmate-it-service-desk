'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, formatRelative } from '@/src/lib/api';
import type { TicketNotification } from '@/src/lib/types';
import { EmptyState, Spinner } from '../ui';

export function NotificationsView() {
  const [items, setItems] = useState<TicketNotification[] | null>(null);
  const [error, setError] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setItems(await api<TicketNotification[]>('/tickets/notifications'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '通知加载失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    try {
      await api(`/tickets/notifications/${id}`, { method: 'PATCH' });
      setItems(
        (current) =>
          current?.map((item) =>
            item.id === id ? { ...item, readAt: new Date().toISOString() } : item,
          ) ?? null,
      );
      window.dispatchEvent(new Event('ticket-notifications-changed'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '通知更新失败');
    }
  }

  const visible = items?.filter((item) => !onlyUnread || !item.readAt);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">消息通知</h1>
          <p className="mt-1 text-[12px] text-muted">工单进展、需要补充的信息和分派提醒</p>
        </div>
        <div className="flex gap-2 text-[12px]">
          <button
            type="button"
            onClick={() => setOnlyUnread((current) => !current)}
            aria-pressed={onlyUnread}
            className="rounded-lg border border-brand-line bg-brand-soft px-3 py-2 font-bold text-brand"
          >
            仅看未读
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-line bg-white px-3 py-2"
          >
            刷新
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl bg-danger-soft p-3 text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      {!items && !error ? (
        <div className="mt-4">
          <Spinner label="加载通知" />
        </div>
      ) : null}
      {visible?.length === 0 ? (
        <EmptyState title={onlyUnread ? '没有未读消息' : '暂无工单消息'} />
      ) : null}
      <div className="mt-4 space-y-2">
        {visible?.map((item) => (
          <article
            key={item.id}
            className="flex items-start justify-between gap-3 rounded-xl border border-line bg-white p-4"
          >
            <div className="min-w-0">
              <Link
                href={`/tickets/${item.ticketId}`}
                className="text-[12px] font-bold text-brand hover:underline"
              >
                {item.ticket.ticketNo}
              </Link>
              <p className="mt-1 break-words text-[13px]">{item.text}</p>
              <p className="mt-1 text-[11px] text-muted">
                {formatRelative(item.createdAt)} · {item.readAt ? '已读' : '未读'}
              </p>
            </div>
            {!item.readAt ? (
              <button
                type="button"
                onClick={() => void markRead(item.id)}
                className="shrink-0 rounded-lg border border-brand-line px-2 py-1 text-[11px] text-brand"
              >
                标为已读
              </button>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
