import { getCurrentUser } from '@/src/lib/server';
import { ChatWorkspace } from '@/src/components/chat/chat-workspace';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return (
    <Suspense>
      <ChatWorkspace user={user} />
    </Suspense>
  );
}
