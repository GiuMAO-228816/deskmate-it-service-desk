'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, RefreshCw, Search, Upload } from 'lucide-react';
import { api, formatRelative } from '@/src/lib/api';
import { EmptyState, Spinner, statusLabelOfDocument } from '@/src/components/ui';
import type {
  Citation,
  KnowledgeDetail,
  KnowledgeDocument,
  KnowledgeVersion,
} from '@/src/lib/types';

const CATEGORIES = [
  '网络与 VPN',
  '软件与桌面',
  '账号与权限',
  '邮箱与协作',
  '设备与资产',
  '服务目录',
  '通用',
];
const SECONDARY =
  'rounded-lg border border-line bg-white px-3 py-2 text-[11px] font-bold hover:border-brand-line hover:text-brand disabled:opacity-40';
const PRIMARY =
  'rounded-lg bg-brand px-3 py-2 text-[11px] font-bold text-white hover:bg-[#2749cc] disabled:opacity-40';
const FIELD = 'h-9 rounded-lg border border-line bg-white px-2.5 text-[12px] focus-ring';

type Stats = { ready: number; processing: number; failed: number; total: number };
type Chunks = {
  total: number;
  items: { index: number; heading: string | null; text: string | null }[];
};

function versionLabel(version: KnowledgeVersion | null, activeId: string | null) {
  if (!version) return '无索引';
  if (version.id === activeId) return '当前版本';
  if (version.status === 'READY') return version.available ? '已建索引' : '历史索引未保留';
  return statusLabelOfDocument(version.status);
}

function TestSearch({
  departments,
  document,
  version,
}: {
  departments: string[];
  document: KnowledgeDetail | null;
  version: KnowledgeVersion | undefined;
}) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('active');
  const [department, setDepartment] = useState('');
  const [result, setResult] = useState<{ context: string; citations: Citation[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = scope === 'version' && !!version?.available && !!document;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    const params = new URLSearchParams({ q: query.trim() });
    if (preview && version && document) {
      params.set('documentId', document.id);
      params.set('versionId', version.id);
    } else if (department) {
      params.set('department', department);
    }
    try {
      const response = await api<{ citations: Citation[] }>(`/knowledge/test-search?${params}`);
      const context =
        preview && version && document
          ? `${document.name} · v${version.version}`
          : department
            ? `线上已启用 · ${department}`
            : '线上已启用 · 全员文档';
      setResult({ context, citations: response.citations });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '检索试查失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="search-test"
      className="mt-4 scroll-mt-24 rounded-xl border border-line bg-white p-5"
    >
      <h2 className="text-[14px] font-bold">检索试查</h2>
      <p className="mt-1 text-[11px] leading-5 text-muted">
        比较线上结果与待发布版本。试查展示评分和原文，线上问答会额外应用相关度阈值。
      </p>
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="试查范围"
          value={preview ? 'version' : 'active'}
          onChange={(event) => {
            setScope(event.target.value);
            setResult(null);
          }}
          className={FIELD}
        >
          <option value="active">线上已启用版本</option>
          {document && version?.available ? (
            <option value="version">所选文档 · v{version.version}</option>
          ) : null}
        </select>
        {!preview ? (
          <select
            aria-label="模拟员工部门"
            value={department}
            onChange={(event) => {
              setDepartment(event.target.value);
              setResult(null);
            }}
            className={FIELD}
          >
            <option value="">全员文档</option>
            {departments.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        ) : null}
        <input
          aria-label="试查问题"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={500}
          required
          placeholder="例如：VPN 证书怎么更新？"
          className={`${FIELD} min-w-[180px] flex-1`}
        />
        <button
          type="submit"
          disabled={busy || !query.trim()}
          className={`${PRIMARY} flex items-center gap-1`}
        >
          <Search size={13} /> {busy ? '检索中…' : '运行试查'}
        </button>
      </form>
      {error ? (
        <p role="alert" className="mt-3 text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-3 space-y-2" aria-live="polite">
          <p className="text-[11px] font-bold text-muted">
            {result.context} · 返回 {result.citations.length} 个片段
          </p>
          {result.citations.map((hit, index) => (
            <details
              key={hit.chunkId}
              open={index === 0}
              className="rounded-lg border border-line bg-[#f8fafc] px-3 py-2"
            >
              <summary className="cursor-pointer text-[12px] font-bold">
                {index + 1}. {hit.title} · v{hit.version} ·{' '}
                {hit.heading || `片段 ${hit.chunkIndex}`} · {hit.score.toFixed(3)}
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-[12px] leading-6 text-muted">
                {hit.text}
              </p>
            </details>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function KnowledgeView() {
  const [documents, setDocuments] = useState<KnowledgeDocument[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [department, setDepartment] = useState('');
  const [category, setCategory] = useState('通用');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState('');
  const [detail, setDetail] = useState<KnowledgeDetail | null>(null);
  const [versionId, setVersionId] = useState('');
  const [chunks, setChunks] = useState<Chunks | null>(null);
  const [chunkError, setChunkError] = useState('');
  const [offset, setOffset] = useState(0);
  const detailRef = useRef<HTMLElement>(null);
  const version = detail?.versions.find((item) => item.id === versionId);

  const load = useCallback(async () => {
    try {
      const [list, counts, groups] = await Promise.all([
        api<KnowledgeDocument[]>('/knowledge/documents'),
        api<Stats>('/knowledge/stats'),
        api<string[]>('/knowledge/departments'),
      ]);
      setDocuments(list);
      setStats(counts);
      setDepartments(groups);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '文档读取失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    void api<KnowledgeDetail>(`/knowledge/documents/${activeId}`, { signal: controller.signal })
      .then((result) => {
        setDetail(result);
        setVersionId(result.versions[0]?.id || '');
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '文档读取失败');
      });
    return () => controller.abort();
  }, [activeId]);

  useEffect(() => {
    if (!activeId || !version?.available) return;
    const controller = new AbortController();
    setChunks(null);
    setChunkError('');
    void api<Chunks>(
      `/knowledge/documents/${activeId}/versions/${version.id}/chunks?offset=${offset}`,
      { signal: controller.signal },
    )
      .then(setChunks)
      .catch((reason) => {
        if (!controller.signal.aborted)
          setChunkError(reason instanceof Error ? reason.message : '片段读取失败');
      });
    return () => controller.abort();
  }, [activeId, offset, version?.available, version?.id]);

  function select(id: string) {
    if (id !== activeId) {
      setDetail(null);
      setChunks(null);
      setOffset(0);
      setActiveId(id);
    }
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  }

  async function mutate(action: string, path: string, method: string, payload?: FormData | object) {
    if (busy) return;
    setBusy(action);
    setError('');
    setMessage('');
    try {
      const result = await api<KnowledgeDetail | { ok: true }>(path, {
        method,
        body: payload instanceof FormData ? payload : payload ? JSON.stringify(payload) : undefined,
      });
      if ('versions' in result) {
        setActiveId(result.id);
        setDetail(result);
        setVersionId(
          result.versions.find((item) => item.id === versionId && action !== 'index')?.id ||
            result.versions[0]?.id ||
            '',
        );
        setOffset(0);
      } else {
        setActiveId('');
        setDetail(null);
      }
      setMessage(
        action === 'index' ? '索引已就绪。可预览片段并试查，验证后发布。' : '操作已完成。',
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作失败');
    } finally {
      await load();
      setBusy('');
    }
  }

  function upload(file: File, id?: string) {
    const form = new FormData();
    form.set('file', file);
    if (!id) {
      form.set('category', category);
      if (department) form.set('department', department);
    }
    void mutate(
      'index',
      id ? `/knowledge/documents/${id}/versions` : '/knowledge/documents',
      'POST',
      form,
    );
  }

  const path = detail ? `/knowledge/documents/${detail.id}` : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">知识库管理</h1>
          <p className="mt-1 text-[12px] text-muted">
            管理文档、预览片段并验证索引，确认后再发布给员工。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-full bg-success-soft px-2.5 py-1 text-success">
            已启用 {stats?.ready ?? '—'}
          </span>
          <span className="rounded-full bg-warn-soft px-2.5 py-1 text-warn">
            待发布 / 建索引 {stats?.processing ?? '—'}
          </span>
          <span className="rounded-full bg-danger-soft px-2.5 py-1 text-danger">
            索引失败 {stats?.failed ?? '—'}
          </span>
          <button
            type="button"
            className={`${SECONDARY} flex items-center gap-1`}
            onClick={() => void load()}
          >
            <RefreshCw size={12} />
            刷新
          </button>
        </div>
      </div>

      {message ? (
        <p
          role="status"
          className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-[12px] text-success"
        >
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          {error}
        </p>
      ) : null}

      <section className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-5">
        <div className="min-w-[200px] flex-1">
          <h2 className="text-[13px] font-bold">上传新文档</h2>
          <p className="mt-1 text-[11px] text-muted">PDF、Markdown、TXT，单文件最多 10 MB。</p>
        </div>
        <select
          aria-label="文档类别"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className={FIELD}
        >
          {CATEGORIES.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <select
          aria-label="文档可见范围"
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
          className={FIELD}
        >
          <option value="">全员可见</option>
          {departments.map((item) => (
            <option key={item} value={item}>
              仅 {item}
            </option>
          ))}
        </select>
        <label
          className={`${PRIMARY} flex cursor-pointer items-center gap-1.5 focus-within:ring-2 focus-within:ring-brand`}
        >
          <Upload size={13} />
          {busy === 'index' ? '正在构建索引…' : '选择文件'}
          <input
            aria-label="选择知识文档"
            type="file"
            accept=".md,.txt,.pdf"
            disabled={!!busy}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
              event.target.value = '';
            }}
          />
        </label>
        <a href="#search-test" className={SECONDARY}>
          前往检索试查
        </a>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="mb-3 text-[13px] font-bold">文档列表</h2>
          {!documents && !error ? <Spinner label="加载知识文档" /> : null}
          {documents?.length === 0 ? <EmptyState title="还没有知识文档" /> : null}
          <div className="max-h-[560px] space-y-2 overflow-y-auto">
            {documents?.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={activeId === item.id}
                onClick={() => select(item.id)}
                disabled={!!busy}
                className={`w-full rounded-lg border px-3 py-2.5 text-left ${activeId === item.id ? 'border-brand-line bg-brand-soft/60' : 'border-line hover:border-brand-line'}`}
              >
                <span className="flex items-start gap-2 text-[12px] font-bold">
                  <FileText size={14} className="mt-0.5 shrink-0 text-brand" />
                  <span className="break-all">{item.name}</span>
                </span>
                <span className="mt-1 block text-[11px] text-muted">
                  {item.category} · {item.departmentScope || '全员可见'} · {item.owner}
                </span>
                <span className="mt-1 block text-[11px] text-muted">
                  {item.status === 'READY' && item.activeVersion
                    ? `生效 v${item.activeVersion.version}`
                    : item.status === 'DISABLED'
                      ? '已停用'
                      : '尚未发布'}
                  {item.indexing
                    ? ' · 正在构建'
                    : item.latestVersion
                      ? ` · 最新 v${item.latestVersion.version} ${versionLabel(item.latestVersion, item.activeVersion?.id || null)}`
                      : ''}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section
          ref={detailRef}
          className="min-h-[280px] scroll-mt-24 rounded-xl border border-line bg-white p-5"
        >
          {!detail ? (
            <EmptyState
              title={activeId && !error ? '正在加载文档详情' : '选择一份文档'}
              hint="检查生效版本、新版索引和原文片段。"
            />
          ) : null}
          {detail && path ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="break-all text-[15px] font-bold">{detail.name}</h2>
                  <p className="mt-1 text-[11px] text-muted">
                    {detail.category} · {detail.departmentScope || '全员可见'} ·{' '}
                    {detail.status === 'READY'
                      ? '已启用'
                      : detail.status === 'DISABLED'
                        ? '已停用'
                        : '尚未发布'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`${SECONDARY} cursor-pointer focus-within:ring-2 focus-within:ring-brand`}
                  >
                    上传新版本
                    <input
                      aria-label="上传新版本"
                      type="file"
                      accept=".md,.txt,.pdf"
                      disabled={!!busy}
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) upload(file, detail.id);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!!busy}
                    className={SECONDARY}
                    onClick={() => void mutate('index', `${path}/reindex`, 'POST')}
                  >
                    重建索引
                  </button>
                  {detail.activeVersionId ? (
                    <button
                      type="button"
                      disabled={!!busy}
                      className={SECONDARY}
                      onClick={() =>
                        void mutate('status', `${path}/status`, 'PATCH', {
                          active: detail.status === 'DISABLED',
                        })
                      }
                    >
                      {detail.status === 'DISABLED' ? '启用' : '停用'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={!!busy}
                    className={`${SECONDARY} text-danger`}
                    onClick={() => {
                      if (confirm('永久删除该文档及所有版本？'))
                        void mutate('delete', path, 'DELETE');
                    }}
                  >
                    删除
                  </button>
                </div>
              </div>
              <div className="mt-4 rounded-lg border border-line bg-[#f8fafc] p-3">
                <p className="text-[12px] font-bold">
                  当前生效版本：
                  {detail.status === 'READY'
                    ? (detail.versions.find((item) => item.id === detail.activeVersionId)
                        ?.version ?? '—')
                    : '—'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select
                    aria-label="预览版本"
                    value={versionId}
                    onChange={(event) => {
                      setVersionId(event.target.value);
                      setOffset(0);
                    }}
                    className={FIELD}
                  >
                    {detail.versions.length === 0 ? <option value="">暂无版本</option> : null}
                    {detail.versions.map((item) => (
                      <option key={item.id} value={item.id}>
                        v{item.version} · {versionLabel(item, detail.activeVersionId)}
                        {item.available ? ` · ${item.chunkCount} 段` : ''}
                      </option>
                    ))}
                  </select>
                  {version?.available && version.id !== detail.activeVersionId ? (
                    <button
                      type="button"
                      disabled={!!busy}
                      className={PRIMARY}
                      onClick={() =>
                        void mutate('publish', `${path}/versions/${version.id}/publish`, 'PATCH')
                      }
                    >
                      {version.version === detail.versions[0]?.version
                        ? '发布此版本'
                        : '切换至此版本'}
                    </button>
                  ) : null}
                </div>
                {version?.errorSummary ? (
                  <p className="mt-2 break-words text-[11px] text-danger">{version.errorSummary}</p>
                ) : null}
                {version?.indexedAt ? (
                  <p className="mt-2 text-[11px] text-muted">
                    索引完成于 {formatRelative(version.indexedAt)}
                  </p>
                ) : null}
              </div>
              {version?.available ? (
                <div className="mt-4">
                  <h3 className="text-[13px] font-bold">片段预览</h3>
                  {chunkError ? (
                    <p role="alert" className="mt-2 text-[12px] text-danger">
                      {chunkError}
                    </p>
                  ) : null}
                  {!chunks && !chunkError ? (
                    <div className="mt-2">
                      <Spinner label="读取片段" />
                    </div>
                  ) : null}
                  <div className="mt-2 space-y-2">
                    {chunks?.items.map((chunk) => (
                      <details
                        key={chunk.index}
                        open={chunk.index === offset + 1}
                        className="rounded-lg border border-line px-3 py-2"
                      >
                        <summary className="cursor-pointer text-[12px] font-bold">
                          片段 {chunk.index} · {chunk.heading || '正文'}
                        </summary>
                        <p className="mt-2 whitespace-pre-wrap break-words text-[12px] leading-6 text-muted">
                          {chunk.text || '向量原文暂不可用，请重建索引。'}
                        </p>
                      </details>
                    ))}
                  </div>
                  {chunks && chunks.total > 10 ? (
                    <div className="mt-3 flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        disabled={!offset}
                        className={SECONDARY}
                        onClick={() => setOffset(offset - 10)}
                      >
                        上一页
                      </button>
                      <span>
                        {offset + 1}–{Math.min(offset + 10, chunks.total)} / {chunks.total}
                      </span>
                      <button
                        type="button"
                        disabled={offset + 10 >= chunks.total}
                        className={SECONDARY}
                        onClick={() => setOffset(offset + 10)}
                      >
                        下一页
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      </div>
      <TestSearch
        key={`${activeId}:${versionId}`}
        departments={departments}
        document={detail}
        version={version}
      />
    </div>
  );
}
