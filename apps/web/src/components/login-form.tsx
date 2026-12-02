'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/src/lib/api';

const DEMO_ACCOUNTS = [
  { label: '林同学 · 员工', email: 'lin.employee@example.com' },
  { label: '周工 · IT 支持', email: 'zhou.it@example.com' },
  { label: '管理员', email: 'admin@example.com' },
];

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('lin.employee@example.com');
  const [password, setPassword] = useState('DeskMate2026!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      router.replace('/chat');
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '登录失败');
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[360px]">
      <h2 className="text-[22px] font-bold">登录工作台</h2>
      <p className="mt-2 text-[12px] text-muted">使用演示账号体验完整的问答与工单闭环。</p>

      <label className="mt-8 block text-[12px] font-bold text-ink">企业邮箱</label>
      <input
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="focus-ring mt-2 h-11 w-full rounded-[10px] border border-line bg-white px-3 text-[13px]"
        placeholder="name@example.com"
        autoComplete="username"
      />

      <label className="mt-4 block text-[12px] font-bold text-ink">密码</label>
      <input
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        className="focus-ring mt-2 h-11 w-full rounded-[10px] border border-line bg-white px-3 text-[13px]"
        placeholder="请输入密码"
        autoComplete="current-password"
      />

      {error ? (
        <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{error}</p>
      ) : null}

      <button
        type="submit"
        disabled={loading}
        className="mt-6 h-11 w-full rounded-[10px] bg-brand text-[13px] font-bold text-white transition hover:bg-[#2749cc] disabled:opacity-60"
      >
        {loading ? '正在登录…' : '登录'}
      </button>

      <div className="mt-8 rounded-xl border border-line bg-[#f8fafc] p-4">
        <p className="text-[11px] font-bold text-muted">演示账号（密码统一为 DeskMate2026!）</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((account) => (
            <button
              key={account.email}
              type="button"
              onClick={() => {
                setEmail(account.email);
                setPassword('DeskMate2026!');
              }}
              className="rounded-lg border border-line bg-white px-2 py-2 text-left text-[11px] text-ink transition hover:border-brand hover:text-brand"
            >
              {account.label}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
