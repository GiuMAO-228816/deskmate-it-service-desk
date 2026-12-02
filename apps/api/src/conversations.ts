import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Db } from './db';
import { actor, type AuthedRequest } from './auth';
import { AgentService } from './agent';

class CreateConversationDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  title?: string;
}

class SendMessageDto {
  @IsString()
  @MinLength(1, { message: '请输入问题' })
  @MaxLength(2000)
  content!: string;

  @IsUUID(undefined, { message: 'requestId 必须是 UUID' })
  requestId!: string;
}

class FeedbackDto {
  @IsBoolean()
  helpful!: boolean;
}

@Injectable()
export class ConversationsService {
  constructor(
    private db: Db,
    private agent: AgentService,
  ) {}

  async list(userId: string) {
    const conversations = await this.db.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
        tickets: {
          select: { ticketNo: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    return conversations.map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      updatedAt: conversation.updatedAt,
      preview: conversation.messages[0]?.content.slice(0, 60) || '还没有消息',
      lastRole: conversation.messages[0]?.role || null,
      ticket: conversation.tickets[0] || null,
      busy: conversation.busy,
    }));
  }

  async create(userId: string, title?: string) {
    return this.db.conversation.create({
      data: { userId, title: title?.trim() || '新的对话' },
    });
  }

  async detail(userId: string, id: string, includeDiagnostics: boolean) {
    const conversation = await this.db.conversation.findFirst({
      where: { id, userId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conversation) throw new NotFoundException('会话不存在');
    const runIds = conversation.messages
      .map((message) => message.runId)
      .filter(Boolean) as string[];
    const runs =
      includeDiagnostics && runIds.length
        ? await this.db.agentRun.findMany({
            where: { id: { in: runIds } },
            select: {
              id: true,
              model: true,
              mode: true,
              status: true,
              durationMs: true,
              retrievalHits: true,
              toolCallCount: true,
            },
          })
        : [];
    const runMap = new Map(runs.map((run) => [run.id, run]));
    return {
      conversation: {
        id: conversation.id,
        title: conversation.title,
        busy: conversation.busy,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
      messages: conversation.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        status: message.status,
        citations: message.citations || [],
        createdAt: message.createdAt,
        helpful: message.helpful,
        run: message.runId ? runMap.get(message.runId) || null : null,
      })),
    };
  }

  async feedback(userId: string, conversationId: string, messageId: string, helpful: boolean) {
    const result = await this.db.message.updateMany({
      where: { id: messageId, conversationId, role: 'assistant', conversation: { userId } },
      data: { helpful },
    });
    if (!result.count) throw new NotFoundException('回答不存在');
    return { helpful };
  }

  async remove(userId: string, id: string) {
    const conversation = await this.db.conversation.findFirst({ where: { id, userId } });
    if (!conversation) throw new NotFoundException('会话不存在');
    if (conversation.busy) throw new ForbiddenException('会话正在处理任务，暂不能删除');
    await this.db.conversation.delete({ where: { id } });
    return { ok: true };
  }

  async send(userId: string, id: string, body: SendMessageDto, user: AuthedRequest['user']) {
    if (!user) throw new ForbiddenException('请先登录');
    const reply = await this.agent.execute(user, id, body.content.trim(), body.requestId);
    if (user.role !== 'EMPLOYEE') return reply;
    return {
      answer: reply.answer,
      status: reply.status,
      citations: reply.citations,
      suggestDraft: reply.suggestDraft,
    };
  }
}

@Controller('conversations')
export class ConversationsController {
  constructor(private service: ConversationsService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.service.list(actor(req).id);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: CreateConversationDto) {
    return this.service.create(actor(req).id, body.title);
  }

  @Get(':id')
  detail(@Req() req: AuthedRequest, @Param('id') id: string) {
    const user = actor(req);
    return this.service.detail(user.id, id, user.role !== 'EMPLOYEE');
  }

  @Put(':id/messages/:messageId/feedback')
  feedback(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() body: FeedbackDto,
  ) {
    return this.service.feedback(actor(req).id, id, messageId, body.helpful);
  }

  @Delete(':id')
  remove(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.service.remove(actor(req).id, id);
  }

  @Post(':id/messages')
  send(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: SendMessageDto) {
    return this.service.send(actor(req).id, id, body, actor(req));
  }
}
