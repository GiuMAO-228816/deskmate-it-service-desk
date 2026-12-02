import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DeskMate · 企业 IT 服务台',
  description: 'DeskMate 为企业员工提供 IT 知识问答、故障排查与工单协助。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
