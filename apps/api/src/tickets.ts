import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Prisma, TicketPriority, TicketStatus, Role } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  CENTRAL_TEAM,
  DUE_SOON_MS,
  firstResponseDeadline,
  maySupportTicket,
  openStatuses,
  ticketScope,
  ticketSla,
  ticketTeam,
} from './ticket-policy';
import { Db } from './db';
import { actor, canHandleTickets, type Actor, type AuthedRequest } from './auth';

const CATEGORIES = ['网络与 VPN', '软件与桌面', '账号与权限', '邮箱与协作', '设备与资产', '其他'];

export class TicketDraftDto {
  @IsString()
  @MinLength(4, { message: '标题至少 4 个字' })
  @MaxLength(60, { message: '标题不超过 60 个字' })
  title!: string;

  @IsString()
  @MinLength(10, { message: '问题描述至少 10 个字' })
  @MaxLength(2000)
  description!: string;

  @IsIn(CATEGORIES, { message: '类别不在服务目录内' })
  category!: string;

  @IsEnum(TicketPriority)
  priority!: TicketPriority;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  impact!: string;

  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: '联系方式应为有效邮箱' })
  contact!: string;

  @IsOptional()
  @IsString()
  conversationId?: string;

  @IsOptional()
  @IsIn(['incident', 'access', 'installation'])
  requestType?: 'incident' | 'access' | 'installation';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  target?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  purpose?: string;
}

class CreateTicketDto extends TicketDraftDto {
  @IsBoolean({ message: '必须显式确认后才能创建工单' })
  confirmed!: boolean;

  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/, { message: '幂等键格式不正确' })
  idempotencyKey!: string;
}

class UpdateStatusDto {
  @IsEnum(TicketStatus)
  status!: TicketStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

class AddEventDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  content!: string;

  @IsOptional()
  @IsIn(['public', 'internal'])
  visibility?: 'public' | 'internal';
}

class AssignTicketDto {
  @IsString()
  @MinLength(1, { message: '请选择负责人' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

class DecisionDto {
  @IsBoolean()
  approved!: boolean;

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

class EmployeeActionDto {
  @IsIn(['close', 'reopen'])
  action!: 'close' | 'reopen';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

const STATUS_LABEL: Record<TicketStatus, string> = {
  PENDING: '待受理',
  ASSIGNED: '已分派',
  PROCESSING: '处理中',
  WAITING_USER: '等待员工',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
};

const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  PENDING: ['ASSIGNED', 'PROCESSING', 'CLOSED'],
  ASSIGNED: ['PROCESSING', 'WAITING_USER', 'RESOLVED'],
  PROCESSING: ['WAITING_USER', 'RESOLVED'],
  WAITING_USER: ['PROCESSING', 'RESOLVED'],
  RESOLVED: ['CLOSED', 'PROCESSING'],
  CLOSED: [],
};

@Injectable()
export class TicketsService {
  constructor(private db: Db) {}

  async list(
    user: Actor,
    query: {
      status?: string;
      keyword?: string;
      mine?: boolean;
      limit?: number;
      queue?: string;
      page?: number;
    },
  ) {
    if (query.keyword != null && (typeof query.keyword !== 'string' || query.keyword.length > 100))
      throw new BadRequestException('工单搜索词最多 100 个字');
    if (
      query.status &&
      (typeof query.status !== 'string' || !Object.hasOwn(TicketStatus, query.status))
    )
      throw new BadRequestException('未知工单状态');
    const now = new Date();
    const scope = ticketScope(user);
    const pendingResponse: Prisma.TicketWhereInput = {
      firstRespondedAt: null,
      status: { in: openStatuses },
    };
    const queues: Record<string, Prisma.TicketWhereInput> = {
      unassigned: { assigneeId: null, status: { in: openStatuses } },
      due_soon: {
        ...pendingResponse,
        responseDueAt: { gt: now, lte: new Date(now.getTime() + DUE_SOON_MS) },
      },
      overdue: { ...pendingResponse, responseDueAt: { lte: now } },
      approval: { approvalStatus: 'pending', status: { in: openStatuses } },
    };
    if (query.queue && (typeof query.queue !== 'string' || !Object.hasOwn(queues, query.queue)))
      throw new BadRequestException('未知工单队列');
    const isStaff = canHandleTickets(user);
    const where: Prisma.TicketWhereInput = {
      AND: [
        scope,
        ...(query.status ? [{ status: query.status as TicketStatus }] : []),
        ...(query.mine && isStaff ? [{ assigneeId: user.id }] : []),
        ...(query.queue && isStaff ? [queues[query.queue]] : []),
        ...(query.keyword
          ? [
              {
                OR: [
                  { title: { contains: query.keyword, mode: 'insensitive' as const } },
                  { ticketNo: { contains: query.keyword, mode: 'insensitive' as const } },
                ],
              },
            ]
          : []),
      ],
    };
    const [items, counts, total, ...queueCounts] = await this.db.$transaction([
      this.db.ticket.findMany({
        where,
        orderBy:
          isStaff && (query.queue === 'due_soon' || query.queue === 'overdue')
            ? [{ responseDueAt: 'asc' }, { id: 'asc' }]
            : isStaff
              ? [{ createdAt: 'desc' }, { id: 'desc' }]
              : [{ status: 'asc' }, { updatedAt: 'desc' }, { id: 'desc' }],
        take: Math.min(query.limit || 30, 100),
        skip: ((query.page || 1) - 1) * Math.min(query.limit || 30, 100),
        include: {
          requester: { select: { name: true, department: true } },
          assignee: { select: { name: true } },
        },
      }),
      this.db.ticket.groupBy({
        by: ['status'],
        where: scope,
        orderBy: { status: 'asc' },
        _count: true,
      }),
      this.db.ticket.count({ where }),
      ...Object.values(queues).map((filter) =>
        this.db.ticket.count({ where: { AND: [scope, filter] } }),
      ),
    ]);
    return {
      items: items.map((item) => ({
        id: item.id,
        ticketNo: item.ticketNo,
        title: item.title,
        status: item.status,
        priority: item.priority,
        category: item.category,
        requester: item.requester.name,
        department: item.requester.department,
        assignee: item.assignee?.name || null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        supportTeam: item.supportTeam,
        responseDueAt: item.responseDueAt,
        sla: ticketSla(item, now),
      })),
      total,
      counts: Object.fromEntries(counts.map((row) => [row.status, row._count])),
      queueCounts: isStaff
        ? Object.fromEntries(Object.keys(queues).map((name, index) => [name, queueCounts[index]]))
        : {},
    };
  }

  async detail(user: Actor, id: string) {
    const ticket = await this.db.ticket.findFirst({
      where: { AND: [{ id }, ticketScope(user)] },
      include: {
        requester: { select: { id: true, name: true, email: true, department: true } },
        assignee: { select: { id: true, name: true } },
        events: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: { select: { name: true } },
            attachments: { select: { id: true, name: true, sizeBytes: true } },
          },
        },
      },
    });
    if (!ticket) throw new NotFoundException('工单不存在或无权查看');
    const isStaff = maySupportTicket(user, ticket);
    const { idempotencyKey: _key, ...publicTicket } = ticket;
    return {
      ...publicTicket,
      canHandle: isStaff,
      isRequester: ticket.requesterId === user.id,
      sla: ticketSla(ticket),
      events: ticket.events
        .filter((event) => isStaff || event.visibility === 'public')
        .map((event) => ({
          id: event.id,
          eventType: event.eventType,
          content: event.content,
          visibility: event.visibility,
          actor: event.actor?.name || '系统',
          createdAt: event.createdAt,
          attachments: event.attachments,
        })),
    };
  }

  async draft(user: Actor, conversationId: string, messageId?: string) {
    const conversation = await this.db.conversation.findFirst({
      where: { id: conversationId, userId: user.id },
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 6 },
        tickets: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!conversation) throw new NotFoundException('会话不存在');
    const messages = messageId
      ? await this.db.message.findMany({
          where: { conversationId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { role: true, content: true, citations: true, id: true },
        })
      : conversation.messages;
    const answerIndex = messageId
      ? messages.findIndex((message) => message.id === messageId && message.role === 'assistant')
      : -1;
    if (messageId && answerIndex < 0) throw new NotFoundException('回答不存在或不属于当前会话');
    const userIndex = messages.findIndex(
      (message, index) => index > answerIndex && message.role === 'user',
    );
    const latestUser = messages[userIndex];
    if (!latestUser) throw new BadRequestException('当前会话还没有可整理的问题');
    const latestAnswer =
      answerIndex >= 0
        ? messages[answerIndex]
        : messages.slice(0, userIndex).find((message) => message.role === 'assistant');
    const citations = (latestAnswer?.citations as { title?: string }[] | null) || [];
    const sourceTitles = [...new Set(citations.map((item) => item.title || '未命名'))];
    const question = latestUser.content;
    const compactTitle = question.replace(/\s+/g, ' ').trim();
    const title = compactTitle.length >= 4 ? compactTitle.slice(0, 32) : `IT 支持：${compactTitle}`;
    const category = /vpn|网络|证书|wifi|无线|连接/i.test(question)
      ? '网络与 VPN'
      : /软件|安装|1603|客户端|驱动/i.test(question)
        ? '软件与桌面'
        : /权限|账号|登录|密码|账户|开通/i.test(question)
          ? '账号与权限'
          : /邮箱|邮件|outlook|日历/i.test(question)
            ? '邮箱与协作'
            : /设备|电脑|打印机|外设/i.test(question)
              ? '设备与资产'
              : '其他';
    const priority = /客户|演示|会议|紧急|全组|多人/.test(question)
      ? TicketPriority.HIGH
      : TicketPriority.MEDIUM;
    const impact = /团队|多人|全组|部门/.test(question) ? '多人受影响' : '仅本人';
    const requestType =
      category === '账号与权限' && /申请|开通/.test(question) && /权限/.test(question)
        ? 'access'
        : category === '软件与桌面' && /申请.{0,10}安装/.test(question)
          ? 'installation'
          : 'incident';
    const description = [
      `员工描述：${question.slice(0, 1250)}${question.length > 1250 ? '…' : ''}`,
      latestAnswer
        ? `DeskMate 已提供建议：\n\n${latestAnswer.content.slice(0, 450)}${latestAnswer.content.length > 450 ? '…' : ''}`
        : '',
      citations.length
        ? `引用资料：${sourceTitles.map((title) => `《${title}》`).join('、')}`
        : '引用资料：此轮回答没有可附的结构化引用',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2000);
    return {
      title,
      description,
      requestType,
      category,
      priority,
      impact,
      contact: user.email,
      conversationId,
      citations,
      existingTicket: conversation.tickets[0]
        ? { id: conversation.tickets[0].id, ticketNo: conversation.tickets[0].ticketNo }
        : null,
      missing: [] as string[],
    };
  }

  validate(draft: TicketDraftDto) {
    const title = draft.title.trim();
    const description = draft.description.trim();
    if (title.length < 4 || description.length < 10)
      throw new BadRequestException('请填写有效的标题与问题描述');
    return { valid: true, normalized: { ...draft, title, description } };
  }

  async create(user: Actor, body: CreateTicketDto) {
    if (!body.confirmed) throw new BadRequestException('必须由员工确认后才能创建工单');
    const existing = await this.db.ticket.findUnique({
      where: { idempotencyKey: body.idempotencyKey },
    });
    if (existing) {
      if (existing.requesterId !== user.id) throw new ForbiddenException('幂等键已被占用');
      return { ticket: existing, duplicated: true };
    }
    const requestType = body.requestType ?? 'incident';
    if (requestType !== 'incident') {
      const expected = requestType === 'access' ? '账号与权限' : '软件与桌面';
      if (body.category !== expected || !body.target?.trim() || !body.purpose?.trim())
        throw new BadRequestException('请选择正确的类别，并填写申请对象及业务用途');
    }
    if (body.title.trim().length < 4 || body.description.trim().length < 10)
      throw new BadRequestException('请填写有效的标题与问题描述');
    const service = await this.db.serviceCategory.findFirst({ where: { name: body.category } });
    const now = new Date();
    const year = new Date(now.getTime() + 8 * 3_600_000).getUTCFullYear();
    try {
      return await this.db.$transaction(async (tx) => {
        if (body.conversationId) {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "Conversation" WHERE id = ${body.conversationId} AND "userId" = ${user.id} FOR UPDATE
          `;
          if (!locked.length) throw new ForbiddenException('会话不存在或不属于当前账号');
          const ticket = await tx.ticket.findFirst({
            where: { conversationId: body.conversationId, requesterId: user.id },
            orderBy: { createdAt: 'desc' },
          });
          if (ticket) return { ticket, duplicated: true };
        }
        const [row] = await tx.$queryRaw<
          { number: bigint }[]
        >`SELECT nextval('ticket_number_seq') AS number`;
        const ticket = await tx.ticket.create({
          data: {
            ticketNo: `IT-${year}-${String(row.number).padStart(4, '0')}`,
            requesterId: user.id,
            conversationId: body.conversationId || null,
            title: body.title.trim(),
            description: body.description.trim(),
            category: body.category,
            priority: body.priority,
            impact: body.impact.trim(),
            contact: body.contact.trim(),
            idempotencyKey: body.idempotencyKey,
            supportTeam: service?.ownerTeam || CENTRAL_TEAM,
            responseDueAt: firstResponseDeadline(now, service?.slaHours || 8),
            requestType,
            requestDetails:
              requestType !== 'incident'
                ? { target: body.target!.trim(), purpose: body.purpose!.trim() }
                : undefined,
            approvalStatus: requestType === 'access' ? 'pending' : null,
            events: {
              create: {
                actorId: user.id,
                eventType: 'created',
                visibility: 'public',
                content: '员工确认后提交工单，等待 IT 支持受理。',
              },
            },
          },
        });
        return { ticket, duplicated: false };
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
      const duplicate = await this.db.ticket.findUnique({
        where: { idempotencyKey: body.idempotencyKey },
      });
      if (!duplicate) throw error;
      if (duplicate.requesterId !== user.id) throw new ForbiddenException('幂等键已被占用');
      return { ticket: duplicate, duplicated: true };
    }
  }

  private async loadForAction(user: Actor, id: string) {
    const ticket = await this.db.ticket.findFirst({ where: { AND: [{ id }, ticketScope(user)] } });
    if (!ticket) throw new NotFoundException('工单不存在或无权查看');
    return ticket;
  }

  private async record(
    user: Actor,
    ticket: Awaited<ReturnType<TicketsService['loadForAction']>>,
    changes: Prisma.TicketUncheckedUpdateManyInput,
    event: { eventType: string; content: string; visibility: 'public' | 'internal' },
    options: { notifyUserId?: string | null; file?: Express.Multer.File } = {},
  ) {
    await this.db.$transaction(async (tx) => {
      const result = await tx.ticket.updateMany({
        where: { id: ticket.id, revision: ticket.revision },
        data: { ...changes, revision: { increment: 1 } },
      });
      if (!result.count) throw new ConflictException('工单刚被更新，请刷新后重试');
      await tx.ticketEvent.create({
        data: {
          ...event,
          ticketId: ticket.id,
          actorId: user.id,
          attachments: options.file
            ? {
                create: {
                  name: options.file.originalname,
                  sizeBytes: options.file.size,
                  data: new Uint8Array(options.file.buffer),
                },
              }
            : undefined,
        },
      });
      if (options.notifyUserId && options.notifyUserId !== user.id) {
        await tx.ticketNotification.create({
          data: {
            userId: options.notifyUserId,
            ticketId: ticket.id,
            text: event.content.slice(0, 180),
          },
        });
      }
    });
  }

  async updateStatus(user: Actor, id: string, body: UpdateStatusDto) {
    const ticket = await this.loadForAction(user, id);
    if (!maySupportTicket(user, ticket))
      throw new ForbiddenException('只有负责该工单的 IT 支持可以更新状态');
    if (ticket.status === body.status) return this.detail(user, id);
    if (!TRANSITIONS[ticket.status].includes(body.status))
      throw new BadRequestException(
        `不能从「${STATUS_LABEL[ticket.status]}」变更为「${STATUS_LABEL[body.status]}」`,
      );
    const note = body.note?.trim();
    if (body.status === 'WAITING_USER' && !note)
      throw new BadRequestException('请说明需要员工补充的信息');
    if (body.status === 'RESOLVED' && !note) throw new BadRequestException('请填写处理结论');
    if (body.status === 'RESOLVED' && ticket.approvalStatus === 'pending')
      throw new BadRequestException('请先完成权限申请审批');
    if (body.status === 'CLOSED' && !note && !ticket.resolution)
      throw new BadRequestException('请填写关闭原因');
    await this.record(
      user,
      ticket,
      {
        status: body.status,
        assigneeId: ticket.assigneeId || user.id,
        waitingFor: body.status === 'WAITING_USER' ? note : null,
        resolution: ['RESOLVED', 'CLOSED'].includes(body.status) ? note || ticket.resolution : null,
        firstRespondedAt: ticket.firstRespondedAt || new Date(),
      },
      {
        eventType: 'status',
        visibility: 'public',
        content: note || `工单状态更新为「${STATUS_LABEL[body.status]}」。`,
      },
      { notifyUserId: ticket.requesterId },
    );
    return this.detail(user, id);
  }

  async assignable(user: Actor) {
    if (!canHandleTickets(user)) throw new ForbiddenException('只有 IT 支持人员可以查看分派名单');
    const roles = user.role === Role.ADMIN ? [Role.IT_AGENT, Role.ADMIN] : [Role.IT_AGENT];
    return this.db.user.findMany({
      where: { status: 'active', role: { in: roles } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, role: true, department: true },
    });
  }

  async assign(user: Actor, id: string, body: AssignTicketDto) {
    const ticket = await this.loadForAction(user, id);
    if (!maySupportTicket(user, ticket)) throw new ForbiddenException('当前账号无权分派该工单');
    if (ticket.status === 'CLOSED' || ticket.status === 'RESOLVED')
      throw new BadRequestException('已结束处理的工单不能分派');
    const assignee = await this.db.user.findFirst({
      where: {
        id: body.assigneeId,
        status: 'active',
        role: { in: user.role === Role.ADMIN ? [Role.IT_AGENT, Role.ADMIN] : [Role.IT_AGENT] },
      },
      select: { id: true, name: true, department: true },
    });
    if (!assignee) throw new BadRequestException('负责人不存在、已停用或无处理权限');
    if (assignee.id === ticket.assigneeId) return this.detail(user, id);
    const note = body.note?.trim();
    const team = ticketTeam(assignee.department);
    const transferred = team && team !== CENTRAL_TEAM && team !== ticket.supportTeam;
    if (transferred && !note) throw new BadRequestException('跨组转派时请填写原因');
    const action = ticket.assigneeId ? '转派' : '分派';
    await this.record(
      user,
      ticket,
      {
        assigneeId: assignee.id,
        supportTeam: transferred ? team : ticket.supportTeam,
        status: ticket.status === 'PENDING' ? 'ASSIGNED' : ticket.status,
      },
      {
        eventType: ticket.assigneeId ? 'reassigned' : 'assigned',
        visibility: 'public',
        content: `${action}给 ${assignee.name}${note ? `：${note}` : ''}`,
      },
      { notifyUserId: assignee.id },
    );
    if (
      transferred &&
      !maySupportTicket(user, { ...ticket, assigneeId: assignee.id, supportTeam: team }) &&
      ticket.requesterId !== user.id
    )
      return null;
    return this.detail(user, id);
  }

  async addEvent(user: Actor, id: string, body: AddEventDto, file?: Express.Multer.File) {
    const ticket = await this.loadForAction(user, id);
    const isSupport = maySupportTicket(user, ticket);
    if (!isSupport && ticket.requesterId !== user.id)
      throw new ForbiddenException('无权更新该工单');
    if (!openStatuses.includes(ticket.status))
      throw new BadRequestException('请先重开工单再补充信息');
    const content = body.content.trim();
    if (!content) throw new BadRequestException('请输入处理记录或补充说明');
    if (file && (!file.size || !/\.(?:png|jpe?g|pdf|txt|log)$/i.test(file.originalname)))
      throw new BadRequestException('附件须为 PNG、JPG、PDF、TXT 或 LOG');
    if (file) {
      const name = file.originalname;
      const utf8 = Buffer.from(name, 'latin1').toString('utf8');
      if (!/[^\x00-\xff]/.test(name) && !utf8.includes('\uFFFD')) file.originalname = utf8;
    }
    const visibility = isSupport ? body.visibility || 'public' : 'public';
    await this.record(
      user,
      ticket,
      {
        ...(ticket.status === 'WAITING_USER' && !isSupport
          ? { status: 'PROCESSING', waitingFor: null }
          : {}),
        ...(isSupport && visibility === 'public'
          ? { firstRespondedAt: ticket.firstRespondedAt || new Date() }
          : {}),
      },
      { eventType: isSupport ? 'comment' : 'reply', content, visibility },
      {
        file,
        notifyUserId:
          visibility === 'public' ? (isSupport ? ticket.requesterId : ticket.assigneeId) : null,
      },
    );
    return this.detail(user, id);
  }

  async employeeAction(user: Actor, id: string, body: EmployeeActionDto) {
    const ticket = await this.loadForAction(user, id);
    if (ticket.requesterId !== user.id)
      throw new ForbiddenException('只有提单人可以确认或申请重开');
    const reason = body.reason?.trim();
    if (body.action === 'close' && ticket.status !== 'RESOLVED')
      throw new BadRequestException('只有已解决工单可以确认关闭');
    if (body.action === 'reopen' && !['CLOSED', 'RESOLVED'].includes(ticket.status))
      throw new BadRequestException('只有已解决或已关闭的工单可以重开');
    if (body.action === 'reopen' && !reason) throw new BadRequestException('请说明重开原因');
    const close = body.action === 'close';
    if (!close && ticket.approvalStatus === 'rejected')
      throw new BadRequestException('审批已拒绝，请在服务目录重新申请权限');
    await this.record(
      user,
      ticket,
      {
        status: close ? 'CLOSED' : ticket.assigneeId ? 'PROCESSING' : 'PENDING',
        waitingFor: null,
        resolution: close ? ticket.resolution : null,
      },
      {
        eventType: close ? 'confirmed' : 'reopened',
        visibility: 'public',
        content: close ? '员工已确认处理结果，工单关闭。' : `员工申请重开：${reason}`,
      },
      { notifyUserId: ticket.assigneeId },
    );
    return this.detail(user, id);
  }

  async decide(user: Actor, id: string, body: DecisionDto) {
    const ticket = await this.loadForAction(user, id);
    if (user.role !== Role.ADMIN || user.id === ticket.requesterId)
      throw new ForbiddenException('权限申请必须由其他管理员审批');
    if (ticket.approvalStatus !== 'pending' || !openStatuses.includes(ticket.status))
      throw new BadRequestException('该工单当前无需审批');
    const reason = body.reason.trim();
    if (reason.length < 2) throw new BadRequestException('请填写审批说明');
    const decision = body.approved ? '审批通过' : '审批拒绝';
    await this.record(
      user,
      ticket,
      {
        approvalStatus: body.approved ? 'approved' : 'rejected',
        ...(body.approved
          ? {}
          : { status: 'RESOLVED', resolution: `${decision}：${reason}`, waitingFor: null }),
        firstRespondedAt: ticket.firstRespondedAt || new Date(),
      },
      { eventType: 'approval', visibility: 'public', content: `${decision}：${reason}` },
      {
        notifyUserId: ticket.requesterId,
      },
    );
    return this.detail(user, id);
  }

  async attachment(user: Actor, id: string, attachmentId: string) {
    const ticket = await this.loadForAction(user, id);
    const item = await this.db.ticketAttachment.findFirst({
      where: {
        id: attachmentId,
        event: {
          ticketId: id,
          ...(maySupportTicket(user, ticket) ? {} : { visibility: 'public' }),
        },
      },
    });
    if (!item) throw new NotFoundException('附件不存在或不可见');
    return item;
  }

  async inbox(user: Actor) {
    return this.db.ticketNotification.findMany({
      where: { userId: user.id, ticket: { is: ticketScope(user) } },
      orderBy: [{ readAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
      take: 30,
      include: { ticket: { select: { ticketNo: true } } },
    });
  }

  async markRead(user: Actor, id: string) {
    await this.db.ticketNotification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }
}

@Controller('tickets')
export class TicketsController {
  constructor(private service: TicketsService) {}

  @Get()
  list(
    @Req() req: AuthedRequest,
    @Query('status') status?: string,
    @Query('keyword') keyword?: string,
    @Query('mine') mine?: string,
    @Query('queue') queue?: string,
    @Query('page') page?: string,
  ) {
    const pageNumber = Number(page || 1);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 100000)
      throw new BadRequestException('分页参数无效');
    return this.service.list(actor(req), {
      status,
      keyword,
      mine: mine === 'true',
      queue,
      page: pageNumber,
    });
  }

  @Get('notifications')
  inbox(@Req() req: AuthedRequest) {
    return this.service.inbox(actor(req));
  }

  @Patch('notifications/:id')
  markRead(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.markRead(actor(req), id);
  }

  @Get('assignees')
  assignable(@Req() req: AuthedRequest) {
    return this.service.assignable(actor(req));
  }

  @Post('draft')
  draft(
    @Req() req: AuthedRequest,
    @Body('conversationId') conversationId: string,
    @Body('messageId') messageId?: string,
  ) {
    if (
      typeof conversationId !== 'string' ||
      (messageId !== undefined && typeof messageId !== 'string')
    )
      throw new BadRequestException('需要有效的会话与回答信息');
    return this.service.draft(actor(req), conversationId, messageId);
  }

  @Post('drafts/validate')
  validate(@Body() body: TicketDraftDto) {
    return this.service.validate(body);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: CreateTicketDto) {
    return this.service.create(actor(req), body);
  }

  @Get(':id')
  detail(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.detail(actor(req), id);
  }

  @Patch(':id/status')
  updateStatus(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: UpdateStatusDto) {
    return this.service.updateStatus(actor(req), id, body);
  }

  @Patch(':id/assign')
  assign(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: AssignTicketDto) {
    return this.service.assign(actor(req), id, body);
  }

  @Post(':id/employee-action')
  employeeAction(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: EmployeeActionDto,
  ) {
    return this.service.employeeAction(actor(req), id, body);
  }

  @Post(':id/approval')
  decide(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: DecisionDto) {
    return this.service.decide(actor(req), id, body);
  }

  @Get(':id/attachments/:attachmentId')
  async attachment(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const item = await this.service.attachment(actor(req), id, attachmentId);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(Buffer.from(item.data), {
      type: 'application/octet-stream',
      length: item.sizeBytes,
    });
  }

  @Post(':id/events')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 } }),
  )
  addEvent(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: AddEventDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.addEvent(actor(req), id, body, file);
  }
}
