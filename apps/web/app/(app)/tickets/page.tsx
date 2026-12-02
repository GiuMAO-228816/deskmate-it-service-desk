import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/src/lib/server';
import { TicketsView } from '@/src/components/views/tickets-view';

export default async function TicketsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <TicketsView user={user} />;
}
