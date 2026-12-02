import { Controller, ForbiddenException, Get, Param, Query, Req } from '@nestjs/common';
import { AgentService } from './agent';
import { actor, type AuthedRequest } from './auth';

@Controller('runs')
export class RunsController {
  constructor(private agent: AgentService) {}

  private operator(req: AuthedRequest) {
    const user = actor(req);
    if (user.role === 'EMPLOYEE') throw new ForbiddenException('运行记录仅供支持与管理员排障');
    return user;
  }

  @Get()
  list(@Req() req: AuthedRequest, @Query('conversationId') conversationId?: string) {
    return this.agent.runsFor(this.operator(req), conversationId);
  }

  @Get('overview')
  overview(@Req() req: AuthedRequest) {
    return this.agent.overview(this.operator(req));
  }

  @Get(':id')
  detail(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.agent.runDetail(this.operator(req), id);
  }
}
