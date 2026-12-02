'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { formatRelative } from '@/src/lib/api';
import type { ConversationSummary, HealthResponse } from '@/src/lib/types';

type KnowledgeStats = {
  ready: number;
  processing: number;
  lastIndexedAt: string | null;
};

export function SessionList({
  conversations,
  activeId,
  onSelect,
  onCreate,
  knowledge,
  health,
  canDiagnose,
  canManageKnowledge,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  knowledge: KnowledgeStats | null;
  health: HealthResponse | null;
  canDiagnose: boolean;
  canManageKnowledge: boolean;
}) {
  const degraded = health ? health.services.filter((service) => !service.ok) : [];
  return (
    <aside className="max-md:max-h-[130px] flex h-full min-h-0 flex-col rounded-[14px] border border-line bg-white p-4">
      <button
        type="button"
        onClick={onCreate}
        className="flex h-[38px] items-center justify-center gap-1 rounded-[9px] bg-brand text-[13px] font-bold text-white transition hover:bg-[#2749cc]"
      >
        <Plus size={15} />
        新建对话
      </button>

      <p className="mt-5 text-[11px] font-bold text-muted">最近会话</p>
      <div className="-mx-1 mt-2 flex-1 space-y-0.5 overflow-y-auto px-1">
        {conversations.length ? (
          conversations.map((conversation) => {
            const active = conversation.id === activeId;
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() => onSelect(conversation.id)}
                className={`w-full rounded-[10px] px-3 py-2.5 text-left transition ${
                  active ? 'bg-brand-soft' : 'hover:bg-[#f7f9fc]'
                }`}
              >
                <p className={`truncate text-[13px] ${active ? 'font-bold text-ink' : 'text-ink'}`}>
                  {conversation.title}
                </p>
                <p className="mt-1 truncate text-[11px] text-muted">
                  {formatRelative(conversation.updatedAt)}
                  {conversation.ticket ? ` · 工单 ${conversation.ticket.ticketNo}` : ''}
                </p>
              </button>
            );
          })
        ) : (
          <p className="px-2 py-6 text-[11.5px] text-muted">还没有会话，点击上方新建。</p>
        )}
      </div>

      {canManageKnowledge ? (
        <div className="mt-3 border-t border-[#eef1f6] pt-3">
          <p className="text-[11px] font-bold text-muted">知识库状态</p>
          <div className="mt-2 rounded-[10px] border border-[#eef1f6] bg-[#f8fafc] p-3">
            <p className="text-[12px]">
              {knowledge
                ? `已启用 ${knowledge.ready} 篇 · 处理中 ${knowledge.processing} 篇`
                : '正在读取知识库状态…'}
            </p>
            <p className="mt-1.5 text-[11px] text-muted">
              {knowledge?.lastIndexedAt
                ? `上次索引成功 ${formatRelative(knowledge.lastIndexedAt)}`
                : '还没有完成索引的文档'}
            </p>
            <Link
              href="/knowledge"
              className="mt-2 inline-block text-[11px] font-bold text-brand hover:underline"
            >
              管理文档 →
            </Link>
          </div>
        </div>
      ) : null}

      {canDiagnose ? (
        <div
          className={`mt-3 rounded-[10px] border p-3 ${
            degraded.length
              ? 'border-[#f1e2cd] bg-warn-soft'
              : 'border-success-line bg-success-soft'
          }`}
        >
          <p className="flex items-center gap-2 text-[12px] font-bold">
            <span
              className={`h-2 w-2 rounded-full ${degraded.length ? 'bg-[#d59a42]' : 'bg-[#22a06b]'}`}
            />
            <span className={degraded.length ? 'text-warn' : 'text-success'}>
              {degraded.length ? '部分依赖异常' : '系统运行正常'}
            </span>
          </p>
          <p className="mt-1.5 text-[10px] text-[#4c7a66]">DeepSeek · Milvus · Ollama</p>
          <p className="mt-0.5 text-[10px] text-[#4c7a66]">
            PostgreSQL · {degraded.length ? `${degraded.length} 项待检查` : '全部就绪'}
          </p>
        </div>
      ) : null}
    </aside>
  );
}
