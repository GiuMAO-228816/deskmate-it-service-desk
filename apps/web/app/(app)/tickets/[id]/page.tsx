import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/src/lib/server';
import { TicketsView } from '@/src/components/views/tickets-view';

export default async function TicketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { id } = await params;
  return <TicketsView user={user} initialActiveId={id} />;
}
