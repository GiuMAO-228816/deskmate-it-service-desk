import { StatusView } from '@/src/components/views/status-view';
import { getCurrentUser } from '@/src/lib/server';
import { redirect } from 'next/navigation';

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.role === 'EMPLOYEE') redirect('/help');
  return <StatusView />;
}
