import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/src/lib/server';
import { LoginForm } from '@/src/components/login-form';

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/chat');

  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-6 py-10">
      <div className="grid w-full max-w-[1040px] overflow-hidden rounded-2xl border border-line bg-white shadow-[0_24px_60px_rgba(21,34,56,0.08)] lg:grid-cols-[1.05fr_1fr]">
        <section className="relative hidden flex-col justify-between bg-night p-10 text-white lg:flex">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-brand">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path d="M3 9h12M9 3v12" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </div>
              <div>
                <p className="text-[17px] font-bold leading-none">DeskMate</p>
                <p className="mt-1 text-[11px] text-[#9fb0d6]">企业 IT 服务台</p>
              </div>
            </div>
            <h1 className="mt-14 text-[26px] font-bold leading-[1.5]">
              先查内部资料，
              <br />
              再决定是否需要工单。
            </h1>
            <p className="mt-4 max-w-[340px] text-[13px] leading-6 text-[#b9c7e4]">
              回答带来源引用，无法解决时由你确认后才提交工单，IT 支持在同一个工作台跟进处理。
            </p>
          </div>
          <ul className="space-y-3 text-[12px] text-[#b9c7e4]">
            <li className="flex items-center gap-2">· 知识库检索（Ollama bge-m3 + Milvus）</li>
            <li className="flex items-center gap-2">· LangChain Agent 与 MCP 只读工具</li>
            <li className="flex items-center gap-2">· 人工确认边界与工单事件留痕</li>
          </ul>
        </section>
        <section className="p-8 sm:p-10">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-brand">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <path d="M3 9h12M9 3v12" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </div>
            <p className="text-[17px] font-bold">DeskMate</p>
          </div>
          <LoginForm />
        </section>
      </div>
    </div>
  );
}
