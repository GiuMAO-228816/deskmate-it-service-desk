import { redirect } from 'next/navigation';
import { AppShell } from '@/src/components/app-shell';
import { getCurrentUser } from '@/src/lib/server';

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <AppShell user={user}>{children}</AppShell>;
}
