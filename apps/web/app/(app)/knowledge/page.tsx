import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/src/lib/server';
import { KnowledgeView } from '@/src/components/views/knowledge-view';

export default async function KnowledgePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN' && user.role !== 'KM') redirect('/help');
  return <KnowledgeView />;
}
