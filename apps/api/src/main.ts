import 'reflect-metadata';
import { Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { Db } from './db';
import { AuthController, AuthGuard } from './auth';
import { ConversationsController, ConversationsService } from './conversations';
import { TicketsController, TicketsService } from './tickets';
import { KnowledgeController } from './knowledge.controller';
import { HealthController } from './health';
import { RunsController } from './runs';
import { CatalogController } from './catalog';
import { KnowledgeService } from './knowledge';
import { EmbeddingsService } from './embeddings';
import { VectorStore } from './vector-store';
import { ToolsService } from './mcp';
import { ModelService } from './model';
import { AgentService } from './agent';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [
    AuthController,
    ConversationsController,
    TicketsController,
    KnowledgeController,
    HealthController,
    RunsController,
    CatalogController,
  ],
  providers: [
    Db,
    EmbeddingsService,
    VectorStore,
    KnowledgeService,
    ToolsService,
    ModelService,
    AgentService,
    ConversationsService,
    TicketsService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
class AppModule {}

async function bootstrap() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
    throw new Error('JWT_SECRET 必须至少 32 个字符，请检查 apps/api/.env');
  const app = await NestFactory.create(AppModule);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser());
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers.origin &&
      req.headers.origin !== (process.env.APP_ORIGIN || 'http://localhost:5191')
    )
      return res.status(403).json({ message: '不允许的请求来源' });
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: [process.env.APP_ORIGIN || 'http://localhost:5191'],
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('DeskMate 企业 IT 服务台 API')
      .setDescription(
        'DeskMate：员工自助问答、知识检索、MCP 只读工具与工单确认闭环。先调用 /api/v1/auth/login 获取 HttpOnly Cookie。',
      )
      .setVersion('1.0')
      .addCookieAuth('deskmate_session')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document);

  app.enableShutdownHooks();
  const port = Number(process.env.PORT || 3311);
  await app.listen(port, '0.0.0.0');
  console.log(`DeskMate API 已启动：http://localhost:${port}/api/v1/health`);
  console.log(`接口文档：http://localhost:${port}/api/docs`);
}

bootstrap().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
