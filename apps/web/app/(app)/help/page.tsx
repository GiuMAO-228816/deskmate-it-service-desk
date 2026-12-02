import { HelpView } from '@/src/components/views/help-view';
import { getCurrentUser } from '@/src/lib/server';
import { redirect } from 'next/navigation';

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <HelpView user={user} />;
}
