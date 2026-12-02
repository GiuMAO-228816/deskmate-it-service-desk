'use client';

import Markdown from 'react-markdown';
import { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { api, formatTime } from '@/src/lib/api';
import type { ChatMessage, Citation, RunDetail } from '@/src/lib/types';

export function groupCitations(citations: Citation[]) {
  const documents = new Map<string, Citation[]>();
  for (const citation of citations) {
    const key = `${citation.documentId}:${citation.version}`;
    const group = documents.get(key) ?? [];
    if (!group.some((item) => item.chunkId === citation.chunkId)) group.push(citation);
    documents.set(key, group);
  }
  return [...documents.values()];
}

export function CitationGroup({ citations }: { citations: Citation[] }) {
  const documents = groupCitations(citations);
  if (!documents.length) return null;
  return (
    <section
      aria-label="回答依据"
      className="rounded-[10px] border border-success-line bg-success-soft px-4 py-3"
    >
      <p className="text-[11px] font-bold text-success">
        回答依据 · {documents.length} 篇文档 ·{' '}
        {documents.reduce((count, items) => count + items.length, 0)} 个片段
      </p>
      <div className="mt-2 space-y-2">
        {documents.map(([first, ...rest]) => (
          <details
            key={first.chunkId}
            className="rounded-lg border border-success-line/80 bg-white/60 px-3 py-2"
          >
            <summary className="cursor-pointer text-[11px] font-bold text-success">
              {first.title} · v{first.version} · {rest.length + 1} 个片段
            </summary>
            <div className="mt-2 space-y-2">
              {[first, ...rest].map((item) => (
                <details key={item.chunkId} className="rounded-md bg-white/70 px-2.5 py-1.5">
                  <summary className="cursor-pointer text-[11px] text-[#3c5a4f]">
                    片段 {item.chunkIndex}
                    {item.heading ? ` · ${item.heading}` : ''}
                  </summary>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-5 text-[#3c5a4f]">
                    {item.text}
                  </p>
                </details>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function RunStrip({ run }: { run: ChatMessage['run'] }) {
  const [steps, setSteps] = useState<RunDetail['steps'] | null>(null);
  const [open, setOpen] = useState(false);
  if (!run) return null;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !steps) {
      try {
        const detail = await api<RunDetail>(`/runs/${run!.id}`);
        setSteps(detail.steps);
      } catch {
        setSteps([]);
      }
    }
  }

  return (
    <div className="mt-2.5">
      <button
        type="button"
        onClick={toggle}
        className="flex w-full items-center gap-2 rounded-lg border border-line bg-[#fbfcfe] px-3 py-2 text-left text-[10.5px] text-muted hover:border-brand-line"
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span className="flex-1 truncate">
          本次运行　{run.model} · {((run.durationMs || 0) / 1000).toFixed(1)}s · 检索命中{' '}
          {run.retrievalHits} · 工具 {run.toolCallCount} 次 ·{' '}
          {run.status === 'COMPLETED' ? '成功' : run.status === 'FAILED' ? '失败' : '处理中'}
        </span>
        <span className="text-brand">详情</span>
      </button>
      {open ? (
        <div className="mt-1.5 space-y-1 rounded-lg border border-line bg-[#fbfcfe] px-3 py-2">
          {steps?.length ? (
            steps.map((step) => (
              <div key={step.id} className="flex gap-2 text-[10.5px] leading-5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-line" />
                <span className="text-ink">{step.title}</span>
                {step.detail ? <span className="truncate text-muted">{step.detail}</span> : null}
                <span className="ml-auto shrink-0 text-muted">{formatTime(step.createdAt)}</span>
              </div>
            ))
          ) : (
            <p className="text-[10.5px] text-muted">暂无步骤详情</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function MarkdownText({ content }: { content: string }) {
  return (
    <div className="break-words [&_p+p]:mt-2 [&_ol]:my-2 [&_ol]:list-decimal [&_ul]:my-2 [&_ul]:list-disc [&_ol]:pl-6 [&_ul]:pl-6 [&_h2]:mt-3 [&_h2]:font-bold [&_h3]:font-bold [&_code]:rounded [&_code]:bg-slate-100 [&_blockquote]:mt-2 [&_blockquote]:border-l-2 [&_blockquote]:border-brand-line [&_blockquote]:pl-3 [&_blockquote]:text-muted [&_pre]:overflow-x-auto">
      <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>
        {content}
      </Markdown>
    </div>
  );
}

export function MessageBubble({
  message,
  onTransfer,
  onFeedback,
  canDiagnose,
}: {
  message: ChatMessage;
  onTransfer: (messageId: string) => void;
  onFeedback: (messageId: string, helpful: boolean) => void;
  canDiagnose: boolean;
}) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[78%] whitespace-pre-wrap rounded-[13px] bg-brand-soft px-4 py-3 text-[13px] leading-[1.75]">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand">
        <svg width="14" height="14" viewBox="0 0 18 18" fill="none">
          <path d="M3 9h12M9 3v12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="text-[13px] font-bold">DeskMate</p>
          {message.citations.length ? (
            <p className="text-[10px] text-muted">
              找到 {groupCitations(message.citations).length} 篇内部文档
            </p>
          ) : null}
          {message.status === 'no_source' ? (
            <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[10px] text-warn">
              未命中知识库
            </span>
          ) : null}
          {message.status === 'error' ? (
            <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] text-danger">
              处理失败
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 text-[13px] leading-[1.85] text-ink">
          <MarkdownText content={message.content} />
        </div>
        {message.citations.length ? (
          <div className="mt-3">
            <CitationGroup citations={message.citations} />
          </div>
        ) : null}
        {canDiagnose ? <RunStrip run={message.run} /> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-muted">回答有帮助吗？</span>
          {([true, false] as const).map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={message.helpful === value}
              onClick={() => onFeedback(message.id, value)}
              className={
                message.helpful === value
                  ? 'rounded-md bg-brand-soft px-2 py-1 font-bold text-brand'
                  : 'rounded-md px-2 py-1 text-muted hover:bg-brand-soft'
              }
            >
              {value ? '有帮助' : '没解决'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onTransfer(message.id)}
          className="mt-2 flex items-center gap-1 text-[10.5px] font-bold text-brand transition hover:underline"
        >
          仍未解决？生成工单草稿
          <ExternalLink size={11} />
        </button>
      </div>
    </div>
  );
}

export function ThinkingBubble({ stage }: { stage: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand">
        <svg width="14" height="14" viewBox="0 0 18 18" fill="none">
          <path d="M3 9h12M9 3v12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </span>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-[#fbfcfe] px-4 py-3 text-[12px] text-muted">
        <span className="flex gap-1">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:0ms]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:120ms]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:240ms]" />
        </span>
        {stage}
      </div>
    </div>
  );
}
