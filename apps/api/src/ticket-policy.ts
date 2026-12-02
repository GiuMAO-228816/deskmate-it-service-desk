import { Prisma, Role, TicketStatus } from '@prisma/client';
import { canHandleTickets, type Actor } from './auth';

export const CENTRAL_TEAM = 'IT 支持中心';

export function ticketTeam(department: string | null) {
  return department === '系统与账号组' ? '身份与权限组' : department;
}

export function ticketScope(user: Actor): Prisma.TicketWhereInput {
  if (user.role === Role.ADMIN || (user.role === Role.IT_AGENT && user.department === CENTRAL_TEAM))
    return {};
  if (!canHandleTickets(user)) return { requesterId: user.id };
  return {
    OR: [
      { assigneeId: user.id },
      { requesterId: user.id },
      ...(user.department ? [{ supportTeam: ticketTeam(user.department)! }] : []),
    ],
  };
}

export function maySupportTicket(
  user: Actor,
  ticket: { requesterId: string; assigneeId: string | null; supportTeam: string },
) {
  if (!canHandleTickets(user)) return false;
  return (
    user.role === Role.ADMIN ||
    user.department === CENTRAL_TEAM ||
    ticket.assigneeId === user.id ||
    ticket.supportTeam === ticketTeam(user.department)
  );
}

export const openStatuses: TicketStatus[] = ['PENDING', 'ASSIGNED', 'PROCESSING', 'WAITING_USER'];

const HOUR = 3_600_000;
export const DUE_SOON_MS = 2 * HOUR;

/** Monday–Friday, 09:00–18:00 Asia/Shanghai. */
export function firstResponseDeadline(createdAt: Date, businessHours: number): Date {
  const local = new Date(createdAt.getTime() + 8 * HOUR);
  let remaining = Math.max(1, businessHours) * HOUR;
  while (true) {
    const day = local.getUTCDay();
    const start = new Date(local).setUTCHours(9, 0, 0, 0);
    const end = new Date(local).setUTCHours(18, 0, 0, 0);
    if (day !== 0 && day !== 6 && local.getTime() < end) {
      const current = Math.max(local.getTime(), start);
      if (remaining <= end - current) return new Date(current + remaining - 8 * HOUR);
      remaining -= end - current;
    }
    local.setUTCDate(local.getUTCDate() + 1);
    local.setUTCHours(9, 0, 0, 0);
  }
}

export function ticketSla(
  ticket: { responseDueAt: Date | null; firstRespondedAt: Date | null; status: TicketStatus },
  now = new Date(),
) {
  if (!ticket.responseDueAt) return null;
  if (ticket.firstRespondedAt)
    return ticket.firstRespondedAt > ticket.responseDueAt ? 'responded_late' : 'responded';
  if (!openStatuses.includes(ticket.status)) return 'ended';
  if (ticket.responseDueAt <= now) return 'overdue';
  if (ticket.responseDueAt.getTime() <= now.getTime() + DUE_SOON_MS) return 'due_soon';
  return 'within';
}
