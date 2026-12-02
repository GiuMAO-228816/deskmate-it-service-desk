'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Clock3, Search } from 'lucide-react';
import { api } from '@/src/lib/api';
import type { CatalogItem, TicketDraft, User } from '@/src/lib/types';
import { DraftCard } from '../chat/draft-card';
import { EmptyState, Spinner } from '../ui';

export function HelpView({ user }: { user: User }) {
  const [services, setServices] = useState<CatalogItem[] | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<TicketDraft | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<CatalogItem[]>('/catalog', { signal: controller.signal })
      .then(setServices)
      .catch(() => {
        if (!controller.signal.aborted) setError('无法加载服务目录，请稍后重试。');
      });
    return () => controller.abort();
  }, []);

  function start(category: string, requestType: TicketDraft['requestType']) {
    setDraft({
      category,
      requestType,
      contact: user.email,
      title: '',
      description: '',
      impact: '仅本人',
      priority: 'MEDIUM',
      existingTicket: null,
      missing: [],
    });
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  }

  const query = search.trim().toLowerCase();
  const filtered = services?.filter((item) =>
    [item.name, item.description, ...item.keywords].some((value) =>
      value.toLowerCase().includes(query),
    ),
  );

  return (
    <div className="mx-auto max-w-5xl">
      <div className="rounded-2xl border border-brand-line bg-brand-soft/50 p-5 sm:p-7">
        <h1 className="text-xl font-bold">IT 服务目录与帮助</h1>
        <p className="mt-2 text-[13px] leading-6 text-muted">
          查找自助指引，也可以直接提交故障或服务申请。
        </p>
        <label className="mt-4 flex max-w-md items-center gap-2 rounded-lg border border-brand-line bg-white px-3">
          <Search size={15} className="text-muted" />
          <input
            aria-label="搜索 IT 服务"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索 VPN、账号、软件…"
            className="h-10 w-full bg-transparent text-[13px] outline-none"
          />
        </label>
      </div>

      {draft ? (
        <div ref={formRef} className="scroll-mt-28">
          <DraftCard
            key={`${draft.category}:${draft.requestType}`}
            draft={draft}
            onClose={() => setDraft(null)}
            onCreated={() => undefined}
          />
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-[13px] text-danger"
        >
          {error}
        </p>
      ) : null}
      {!services && !error ? (
        <div className="mt-6">
          <Spinner label="读取服务目录" />
        </div>
      ) : null}
      {filtered?.length === 0 ? (
        <EmptyState title="未找到匹配的服务" hint="试试「VPN」「邮箱」，或提交其他问题。" />
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {filtered?.map((service) => (
          <section
            key={service.id}
            className="flex flex-col rounded-xl border border-line bg-white p-5"
          >
            <h2 className="text-[15px] font-bold">{service.name}</h2>
            <p className="mt-1 text-[12px] leading-5 text-muted">{service.description}</p>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <Clock3 size={13} /> {service.slaHours} 个工作小时内首次响应 · {service.ownerTeam}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Link
                href={`/chat?q=${encodeURIComponent(`我想了解「${service.name}」的处理流程和申请方式`)}`}
                className="inline-flex items-center gap-1 rounded-md border border-brand-line px-2.5 py-1.5 text-[11px] font-bold text-brand"
              >
                自助指引 <ArrowUpRight size={12} />
              </Link>
              <button
                type="button"
                onClick={() => start(service.name, 'incident')}
                className="rounded-md bg-brand-soft px-2.5 py-1.5 text-[11px] font-bold text-brand"
              >
                提交工单
              </button>
              {service.name === '账号与权限' || service.name === '软件与桌面' ? (
                <button
                  type="button"
                  onClick={() =>
                    start(service.name, service.name === '账号与权限' ? 'access' : 'installation')
                  }
                  className="rounded-md bg-brand px-2.5 py-1.5 text-[11px] font-bold text-white"
                >
                  {service.name === '账号与权限' ? '申请权限' : '申请安装'}
                </button>
              ) : null}
            </div>
          </section>
        ))}
      </div>

      <section className="mt-4 rounded-xl border border-line bg-white p-5 text-[12px] leading-6 text-muted">
        <h2 className="text-[14px] font-bold text-ink">服务须知</h2>
        <p className="mt-1">
          工作时间为周一至周五 09:00–18:00（北京时间）。首次响应指 IT 公开回复或确认受理。
        </p>
        <p>
          在工单详情可补充截图或日志、确认处理结果，或说明原因后重新打开工单。提交前请移除密码、令牌等敏感信息。
        </p>
        <button
          type="button"
          onClick={() => start('其他', 'incident')}
          className="mt-2 font-bold text-brand hover:underline"
        >
          提交其他问题 →
        </button>
      </section>
    </div>
  );
}
