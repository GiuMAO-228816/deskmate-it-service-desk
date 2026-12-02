import { cookies } from 'next/headers';
import type { User } from './types';

const API_ORIGIN = process.env.API_ORIGIN || 'http://localhost:3311';

export async function getCurrentUser(): Promise<User | null> {
  const store = await cookies();
  const token = store.get('deskmate_session')?.value;
  if (!token) return null;
  try {
    const response = await fetch(`${API_ORIGIN}/api/v1/auth/me`, {
      headers: { cookie: `deskmate_session=${token}` },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { user: User };
    return data.user;
  } catch {
    return null;
  }
}
