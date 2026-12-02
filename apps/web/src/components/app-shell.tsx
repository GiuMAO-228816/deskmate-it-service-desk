'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/src/lib/api';
import { ROLE_LABEL, type TicketNotification, type User } from '@/src/lib/types';

export function AppShell({ user, children }: { user: User; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const support = user.role === 'IT_AGENT' || user.role === 'ADMIN';
  const nav = [
    { href: '/chat', label: '对话' },
    { href: '/tickets', label: support ? '工单队列' : '我的工单' },
    { href: '/help', label: '服务目录' },
    ...(user.role === 'KM' || user.role === 'ADMIN'
      ? [{ href: '/knowledge', label: '知识库' }]
      : []),
    ...(user.role !== 'EMPLOYEE'
      ? [
          { href: '/runs', label: '运行记录' },
          { href: '/status', label: '系统状态' },
        ]
      : []),
  ];

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      void api<TicketNotification[]>('/tickets/notifications', { signal: controller.signal })
        .then((items) => setUnread(items.filter((item) => !item.readAt).length))
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('ticket-notifications-changed', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('ticket-notifications-changed', refresh);
    };
  }, [pathname]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 shrink-0 border-b border-line bg-white">
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
          <Link href="/chat" className="flex items-center gap-2.5">
            <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-brand">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <path d="M3 9h12M9 3v12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </span>
            <span className="text-[17px] font-bold leading-none">DeskMate</span>
            <span className="ml-1 hidden text-[11px] text-muted xl:block">企业 IT 服务台</span>
          </Link>

          <nav className="order-last flex w-full items-center gap-0.5 overflow-x-auto md:order-none md:ml-4 md:w-auto">
            {nav.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`shrink-0 rounded-lg px-2.5 py-2 text-[12px] transition ${
                    active ? 'bg-brand-soft font-bold text-brand' : 'text-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-5">
            <Link
              href="/notifications"
              className="relative flex items-center gap-1 text-[12px] text-muted hover:text-brand"
              aria-label={unread ? `消息通知，${unread} 条未读` : '消息通知'}
            >
              <Bell size={17} />
              {unread ? (
                <span className="rounded-full bg-brand px-1.5 text-[10px] font-bold text-white">
                  {unread}
                </span>
              ) : null}
            </Link>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex items-center gap-2"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-[12px] font-bold text-brand">
                  {user.name.slice(0, 1)}
                </span>
                <span className="text-[13px]">{user.name}</span>
                <span className="rounded-full bg-[#f1f4f9] px-2 py-0.5 text-[10px] text-muted">
                  {ROLE_LABEL[user.role]}
                </span>
              </button>
              {menuOpen ? (
                <div className="absolute right-0 top-11 w-52 rounded-xl border border-line bg-white p-2 shadow-lg">
                  <p className="px-2 py-1.5 text-[11px] text-muted">{user.email}</p>
                  <p className="px-2 pb-2 text-[11px] text-muted">
                    {user.department || '未分配部门'}
                  </p>
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full rounded-lg px-2 py-2 text-left text-[12px] text-danger hover:bg-danger-soft"
                  >
                    退出登录
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-6">{children}</main>
    </div>
  );
}
