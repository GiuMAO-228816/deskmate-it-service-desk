'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '@/src/lib/api';
import { Dot, Spinner } from '@/src/components/ui';
import type { HealthResponse } from '@/src/lib/types';

export function StatusView() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setHealth(await api<HealthResponse>('/health?probe=1'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '状态检查失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold">系统状态</h1>
          <p className="mt-1 text-[11.5px] text-muted">检查业务依赖和对话模型的连通性。</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[11.5px] hover:text-ink"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          重新检测
        </button>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[11.5px] text-danger">
          {error}
        </p>
      ) : null}

      <div
        className={`mt-4 flex items-center gap-3 rounded-[14px] border px-5 py-4 ${
          health?.status === 'ok'
            ? 'border-success-line bg-success-soft'
            : 'border-[#f1e2cd] bg-warn-soft'
        }`}
      >
        <Dot ok={health?.status === 'ok'} />
        <p className="text-[13px] font-bold">
          {loading
            ? '正在检测依赖…'
            : health?.status === 'ok'
              ? '全部依赖正常'
              : '部分依赖不可用，问答能力可能降级'}
        </p>
        <p className="ml-auto text-[10.5px] text-muted">
          {health ? `检测时间 ${new Date(health.checkedAt).toLocaleTimeString('zh-CN')}` : ''}
        </p>
      </div>

      {loading && !health ? (
        <div className="mt-6">
          <Spinner label="正在探测 DeepSeek / Ollama / Milvus / PostgreSQL" />
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {health?.services.map((service) => (
            <section key={service.key} className="rounded-[14px] border border-line bg-white p-4">
              <div className="flex items-center gap-2">
                <Dot ok={service.ok} />
                <p className="text-[12.5px] font-bold">{service.name}</p>
                <span className="ml-auto text-[10px] text-muted">
                  {service.latencyMs ? `${service.latencyMs}ms` : '—'}
                </span>
              </div>
              <p
                className={`mt-2 text-[10.5px] leading-5 ${service.ok ? 'text-muted' : 'text-warn'}`}
              >
                {service.detail}
              </p>
            </section>
          ))}
        </div>
      )}

      <p className="mt-4 text-[10.5px] leading-5 text-muted">
        说明：DeepSeek 探测会发送一次仅含 ping
        的最小请求；密钥只从服务端环境变量读取，前端与日志均不保存。 Ollama 与 Milvus
        为本地容器，未启动时对话会明确提示知识检索不可用，不会伪造引用。
      </p>
    </div>
  );
}
