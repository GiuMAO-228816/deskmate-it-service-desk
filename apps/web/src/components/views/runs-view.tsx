'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, formatRelative, formatTime } from '@/src/lib/api';
import { Dot, EmptyState, Spinner } from '@/src/components/ui';
import type { RunDetail, RunSummary } from '@/src/lib/types';

const MODE_LABEL: Record<string, string> = {
  llm: 'LangChain + DeepSeek',
  fallback: '本地知识库模式',
};

type Overview = {
  total: number;
  failed: number;
  fallback: number;
  helpful: number;
  unhelpful: number;
};

export function RunsView() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [list, stats] = await Promise.all([
        api<RunSummary[]>('/runs'),
        api<Overview>('/runs/overview'),
      ]);
      setOverview(stats);
      setRuns(list);
      setActiveId((current) => current || list[0]?.id || null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '运行记录加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    api<RunDetail>(`/runs/${activeId}`)
      .then(setDetail)
      .catch((reason) => setError(reason instanceof Error ? reason.message : '详情加载失败'));
  }, [activeId]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold">运行记录</h1>
          <p className="mt-1 text-[11.5px] text-muted">
            记录每次 Agent 运行的模型、耗时、检索命中、MCP 工具调用与步骤，便于排查与验收。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[11.5px] hover:text-ink"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
          {error}
        </p>
      ) : null}

      {overview ? (
        <section
          aria-label="近 7 天运行概览"
          className="mt-4 rounded-xl border border-line bg-white p-4"
        >
          <h2 className="text-[13px] font-bold">近 7 天运行概览</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ['运行次数', overview.total],
              ['失败', overview.failed],
              ['本地降级', overview.fallback],
              ['有帮助', overview.helpful],
              ['没解决', overview.unhelpful],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-[#f8fafc] p-2.5">
                <p className="text-[11px] text-muted">{label}</p>
                <p className="mt-0.5 text-[20px] font-bold">{value}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
        <section className="max-h-[calc(100vh-200px)] min-h-[480px] overflow-y-auto rounded-[14px] border border-line bg-white p-3">
          {loading ? (
            <div className="py-10 text-center">
              <Spinner label="加载运行记录" />
            </div>
          ) : runs.length ? (
            runs.map((run) => (
              <button
                key={run.id}
                type="button"
                onClick={() => setActiveId(run.id)}
                className={`mb-1 w-full rounded-[10px] px-3 py-2.5 text-left transition ${
                  run.id === activeId ? 'bg-brand-soft' : 'hover:bg-[#f7f9fa]'
                }`}
              >
                <div className="flex items-center gap-2 text-[10.5px] text-muted">
                  <Dot ok={run.status === 'COMPLETED'} />
                  <span>{formatRelative(run.createdAt)}</span>
                  <span>· {run.user}</span>
                  <span className="ml-auto">{MODE_LABEL[run.mode] || run.mode}</span>
                </div>
                <p className="mt-1 truncate text-[12px] font-bold">{run.input}</p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {run.model} · {((run.durationMs || 0) / 1000).toFixed(1)}s · 检索命中{' '}
                  {run.retrievalHits} · 工具 {run.toolCallCount} 次 · token {run.tokenUsage}
                </p>
              </button>
            ))
          ) : (
            <EmptyState
              title="还没有运行记录"
              hint="在对话页提一个问题后，这里会出现完整执行链路。"
            />
          )}
        </section>

        <section className="min-h-[480px] rounded-[14px] border border-line bg-white p-6">
          {detail ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] text-muted">
                    {detail.id} · {new Date(detail.createdAt).toLocaleString('zh-CN')}
                  </p>
                  <h2 className="mt-1.5 text-[15px] font-bold">{detail.input}</h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] ${
                    detail.status === 'COMPLETED'
                      ? 'bg-success-soft text-success'
                      : 'bg-danger-soft text-danger'
                  }`}
                >
                  {detail.status}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-[10px] bg-[#f8fafc] p-4 text-[11px] sm:grid-cols-4">
                <p>
                  <span className="block text-[10px] text-muted">模型</span>
                  {detail.model}
                </p>
                <p>
                  <span className="block text-[10px] text-muted">模式</span>
                  {MODE_LABEL[detail.mode] || detail.mode}
                </p>
                <p>
                  <span className="block text-[10px] text-muted">耗时</span>
                  {((detail.durationMs || 0) / 1000).toFixed(1)}s
                </p>
                <p>
                  <span className="block text-[10px] text-muted">token</span>
                  {detail.tokenUsage}
                </p>
              </div>

              <p className="mt-5 text-[11px] font-bold text-muted">执行步骤</p>
              <div className="mt-2 space-y-2 border-l border-[#e5eaf1] pl-4">
                {detail.steps.map((step) => (
                  <div key={step.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-brand" />
                    <p className="text-[11.5px] font-bold">{step.title}</p>
                    {step.detail ? (
                      <p className="mt-0.5 break-all text-[10.5px] leading-5 text-muted">
                        {step.detail}
                      </p>
                    ) : null}
                    <p className="text-[10px] text-muted">{formatTime(step.createdAt)}</p>
                  </div>
                ))}
              </div>

              {detail.toolCalls.length ? (
                <>
                  <p className="mt-5 text-[11px] font-bold text-muted">MCP 工具调用</p>
                  <div className="mt-2 space-y-1.5">
                    {detail.toolCalls.map((call) => (
                      <div
                        key={call.id}
                        className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[10.5px]"
                      >
                        <Dot ok={call.ok} />
                        <span className="font-bold">{call.tool}</span>
                        <span className="text-muted">{call.durationMs}ms</span>
                        {call.error ? <span className="text-danger">{call.error}</span> : null}
                        <span className="ml-auto text-muted">{formatTime(call.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}

              {detail.output ? (
                <>
                  <p className="mt-5 text-[11px] font-bold text-muted">最终回答</p>
                  <p className="mt-1.5 whitespace-pre-wrap rounded-[10px] bg-[#f8fafc] p-4 text-[11.5px] leading-6">
                    {detail.output}
                  </p>
                </>
              ) : null}
            </>
          ) : (
            <EmptyState title="选择左侧记录查看执行链路" />
          )}
        </section>
      </div>
    </div>
  );
}
