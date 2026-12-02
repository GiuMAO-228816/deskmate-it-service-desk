'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowUp } from 'lucide-react';
import { api, newRequestId } from '@/src/lib/api';
import type {
  AgentReply,
  CatalogItem,
  ChatMessage,
  ConversationSummary,
  HealthResponse,
  RunSummary,
  TicketDraft,
  TicketSummary,
  User,
} from '@/src/lib/types';
import { MessageBubble, ThinkingBubble } from './message';
import { DraftCard } from './draft-card';
import { RightRail } from './right-rail';
import { SessionList } from './session-list';

type Detail = {
  conversation: { id: string; title: string; busy: boolean };
  messages: ChatMessage[];
};

type KnowledgeStats = { ready: number; processing: number; lastIndexedAt: string | null };

const QUICK_QUESTIONS = [
  'VPN 提示证书已过期，怎么处理？',
  '软件安装报错 1603 怎么办？',
  '如何申请财务系统权限？',
  '帮我查一下我的工单进度',
];

export function ChatWorkspace({ user }: { user: User }) {
  const search = useSearchParams();
  const question = search.get('q');
  const canDiagnose = user.role !== 'EMPLOYEE';
  const canManageKnowledge = user.role === 'ADMIN' || user.role === 'KM';
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [stage, setStage] = useState('正在理解问题…');
  const [draft, setDraft] = useState<TicketDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [error, setError] = useState('');
  const [knowledge, setKnowledge] = useState<KnowledgeStats | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef<string | null>(null);

  activeIdRef.current = activeId;

  const loadSide = useCallback(async () => {
    const [stats, status, ticketList, catalogList, runList] = await Promise.all([
      api<KnowledgeStats>('/knowledge/stats').catch(() => null),
      api<HealthResponse>('/health').catch(() => null),
      api<{ items: TicketSummary[] }>('/tickets').catch(() => ({ items: [] })),
      api<CatalogItem[]>('/catalog').catch(() => []),
      canDiagnose ? api<RunSummary[]>('/runs').catch(() => []) : Promise.resolve([]),
    ]);
    setKnowledge(stats);
    setHealth(status);
    setTickets(ticketList.items);
    setCatalog(catalogList);
    setRuns(runList);
  }, [canDiagnose]);

  const loadConversations = useCallback(async (preferred?: string) => {
    const list = await api<ConversationSummary[]>('/conversations');
    setConversations(list);
    return list;
  }, []);

  const open = useCallback(async (id: string) => {
    setActiveId(id);
    setDraft(null);
    setError('');
    try {
      const detail = await api<Detail>(`/conversations/${id}`);
      setMessages(detail.messages);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '会话加载失败');
    }
  }, []);

  const createConversation = useCallback(async () => {
    const created = await api<{ id: string }>('/conversations', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await loadConversations();
    setMessages([]);
    setDraft(null);
    setActiveId(created.id);
    return created.id;
  }, [loadConversations]);

  useEffect(() => {
    (async () => {
      try {
        const list = await loadConversations();
        if (list.length) await open(list[0].id);
        else await createConversation();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '初始化失败');
      }
      await loadSide();
    })();
  }, [createConversation, loadConversations, loadSide, open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending, draft]);

  const openDraft = useCallback(async (messageId?: string) => {
    const id = activeIdRef.current;
    if (!id) return;
    setDraftLoading(true);
    setError('');
    try {
      const result = await api<TicketDraft>('/tickets/draft', {
        method: 'POST',
        body: JSON.stringify({ conversationId: id, messageId }),
      });
      if (activeIdRef.current === id) setDraft(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '生成草稿失败');
    } finally {
      setDraftLoading(false);
    }
  }, []);

  useEffect(() => {
    if (question) setInput(question.slice(0, 2000));
  }, [question]);

  async function feedback(messageId: string, helpful: boolean) {
    const id = activeIdRef.current;
    if (!id) return;
    try {
      await api(`/conversations/${id}/messages/${messageId}/feedback`, {
        method: 'PUT',
        body: JSON.stringify({ helpful }),
      });
      setMessages((current) =>
        current.map((message) => (message.id === messageId ? { ...message, helpful } : message)),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '反馈保存失败');
    }
  }

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || sending) return;
      let conversationId = activeIdRef.current;
      if (!conversationId) conversationId = await createConversation();
      const optimistic: ChatMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        content: text,
        status: 'ok',
        citations: [],
        createdAt: new Date().toISOString(),
        run: null,
      };
      setMessages((current) => [...current, optimistic]);
      setInput('');
      setDraft(null);
      setSending(true);
      setStage('正在检索内部知识库…');
      setError('');

      const timer = setTimeout(() => setStage('正在组织回答与引用来源…'), 3500);
      try {
        const reply = await api<AgentReply>(`/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ content: text, requestId: newRequestId() }),
        });
        await open(conversationId);
        await loadConversations();
        await loadSide();
        if (reply.suggestDraft) {
          const result = await api<TicketDraft>('/tickets/draft', {
            method: 'POST',
            body: JSON.stringify({ conversationId }),
          });
          setDraft(result);
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '发送失败');
        await open(conversationId);
      } finally {
        clearTimeout(timer);
        setSending(false);
      }
    },
    [createConversation, loadConversations, loadSide, open, sending],
  );

  const askCategory = useCallback(
    (question: string) => {
      void send(question);
    },
    [send],
  );

  return (
    <div className="grid min-h-[600px] grid-cols-1 md:h-[calc(100vh-112px)] md:grid-cols-[220px_minmax(0,1fr)] gap-4 xl:grid-cols-[264px_minmax(0,1fr)_392px]">
      <SessionList
        conversations={conversations}
        activeId={activeId}
        onSelect={(id) => {
          if (!sending) void open(id);
        }}
        onCreate={createConversation}
        knowledge={knowledge}
        health={health}
        canDiagnose={canDiagnose}
        canManageKnowledge={canManageKnowledge}
      />

      <section className="flex h-full min-h-0 flex-col rounded-[14px] border border-line bg-white">
        <div className="flex h-[52px] shrink-0 items-center border-b border-[#eef1f6] px-6">
          <p className="text-[15px] font-bold">IT 服务助手</p>
          <span className="ml-3 h-2 w-2 rounded-full bg-[#22a06b]" />
          <p className="ml-1.5 text-[11px] text-muted">企业知识问答与提单</p>
          <p className="ml-auto text-[10.5px] text-muted">
            {health?.services.find((service) => service.key === 'ollama')?.ok
              ? '检索链路正常'
              : health
                ? '暂时无法检索'
                : '正在检查检索服务'}
          </p>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {!messages.length && !sending ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h2 className="text-[20px] font-bold">你好，{user.name}</h2>
              <p className="mt-2 max-w-[400px] text-[13px] leading-6 text-muted">
                描述你的 IT 问题，我会先查找内部指引；需要时帮你整理服务工单。
              </p>
              <div className="mt-6 flex max-w-[560px] flex-wrap justify-center gap-2">
                {QUICK_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => askCategory(question)}
                    className="rounded-full border border-line bg-white px-3.5 py-2 text-[11.5px] text-ink transition hover:border-brand hover:text-brand"
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              onTransfer={openDraft}
              onFeedback={feedback}
              canDiagnose={canDiagnose}
            />
          ))}

          {sending ? <ThinkingBubble stage={stage} /> : null}

          {draftLoading ? (
            <p className="rounded-xl border border-line bg-[#fbfcfe] px-4 py-3 text-[11.5px] text-muted">
              正在整理工单草稿…
            </p>
          ) : null}

          {draft ? (
            <DraftCard
              key={JSON.stringify([draft.title, draft.citations?.map((item) => item.chunkId)])}
              draft={draft}
              onClose={() => setDraft(null)}
              onCreated={() => {
                void loadSide();
                void loadConversations();
              }}
            />
          ) : null}

          {error ? (
            <p className="rounded-xl border border-[#f4d7d5] bg-danger-soft px-4 py-3 text-[11.5px] text-danger">
              {error}
            </p>
          ) : null}

          <div ref={bottomRef} />
        </div>

        <div className="shrink-0 border-t border-[#eef1f6] px-6 py-4">
          <div className="flex items-end gap-2 rounded-xl border border-brand-line bg-white px-4 py-2.5">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send(input);
                }
              }}
              rows={1}
              placeholder="继续描述问题或补充错误信息…"
              className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent text-[13px] leading-6 outline-none placeholder:text-muted"
            />
            <button
              type="button"
              onClick={() => void send(input)}
              disabled={sending || !input.trim()}
              className="mb-0.5 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-brand text-white transition hover:bg-[#2749cc] disabled:opacity-40"
              aria-label="发送"
            >
              <ArrowUp size={17} />
            </button>
          </div>
          <p className="mt-2 text-[10px] text-muted">
            DeskMate 只提供指引与工单协助，不会执行权限变更或设备操作。Enter 发送，Shift + Enter
            换行。
          </p>
        </div>
      </section>

      <RightRail
        tickets={tickets}
        catalog={catalog}
        runs={runs}
        isStaff={user.role === 'ADMIN' || user.role === 'IT_AGENT'}
        canDiagnose={canDiagnose}
        onAsk={askCategory}
        onDraft={() => void openDraft()}
      />
    </div>
  );
}
