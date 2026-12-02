import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { actor, canManageKnowledge, type AuthedRequest } from './auth';
import { KnowledgeService } from './knowledge';
import { EmbeddingsService } from './embeddings';
import { VectorStore } from './vector-store';
import { Db } from './db';

class ToggleDto {
  @IsBoolean()
  active!: boolean;
}

class IndexBodyDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;
}

@Controller('knowledge')
export class KnowledgeController {
  constructor(
    private knowledge: KnowledgeService,
    private embeddings: EmbeddingsService,
    private vectors: VectorStore,
    private db: Db,
  ) {}

  @Get('stats')
  stats(@Req() req: AuthedRequest) {
    const user = actor(req);
    return this.knowledge.stats(canManageKnowledge(user) ? undefined : user);
  }

  @Get('documents')
  documents(@Req() req: AuthedRequest) {
    this.requireManager(req);
    return this.knowledge.list();
  }

  private requireManager(req: AuthedRequest) {
    if (!canManageKnowledge(actor(req)))
      throw new ForbiddenException('只有知识管理员可以操作知识库');
  }

  @Get('departments')
  departments(@Req() req: AuthedRequest) {
    this.requireManager(req);
    return this.knowledge.departments();
  }

  @Get('documents/:id')
  details(@Req() req: AuthedRequest, @Param('id') id: string) {
    this.requireManager(req);
    return this.knowledge.document(id);
  }

  @Get('documents/:id/versions/:versionId/chunks')
  chunks(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Query('offset') offset?: string,
  ) {
    this.requireManager(req);
    const start = Number(offset || 0);
    if (!Number.isSafeInteger(start) || start < 0) throw new BadRequestException('分页参数无效');
    return this.knowledge.chunks(id, versionId, start);
  }

  @Post('documents/:id/versions')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  uploadVersion(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    this.requireManager(req);
    return this.knowledge.uploadVersion(id, file);
  }

  @Patch('documents/:id/versions/:versionId/publish')
  publish(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    this.requireManager(req);
    return this.knowledge.publish(id, versionId);
  }

  @Post('documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  upload(
    @Req() req: AuthedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: IndexBodyDto,
  ) {
    const user = actor(req);
    if (!canManageKnowledge(user)) throw new ForbiddenException('只有知识管理员可以上传文档');
    return this.knowledge.saveUpload(
      file,
      user.id,
      body.category || '通用',
      body.department?.trim(),
    );
  }

  @Post('documents/:id/reindex')
  async reindex(@Req() req: AuthedRequest, @Param('id') id: string) {
    const user = actor(req);
    if (!canManageKnowledge(user)) throw new ForbiddenException('只有知识管理员可以重建索引');
    return this.knowledge.indexDocument(id, { publish: false });
  }

  @Patch('documents/:id/status')
  async toggle(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: ToggleDto) {
    const user = actor(req);
    if (!canManageKnowledge(user)) throw new ForbiddenException('只有知识管理员可以启停文档');
    return this.knowledge.toggle(id, body.active);
  }

  @Delete('documents/:id')
  async remove(@Req() req: AuthedRequest, @Param('id') id: string) {
    const user = actor(req);
    if (!canManageKnowledge(user)) throw new ForbiddenException('只有知识管理员可以删除文档');
    return this.knowledge.remove(id);
  }

  @Get('search')
  async search(@Req() req: AuthedRequest, @Query('q') query: string) {
    if (typeof query !== 'string' || !query.trim() || query.length > 500)
      throw new BadRequestException('请输入 1–500 字的检索词');
    return { citations: await this.knowledge.search(query.trim(), 8, actor(req)) };
  }

  @Get('test-search')
  async testSearch(
    @Req() req: AuthedRequest,
    @Query('q') query: string,
    @Query('documentId') id?: string,
    @Query('versionId') versionId?: string,
    @Query('department') department?: string,
  ) {
    this.requireManager(req);
    if (
      typeof query !== 'string' ||
      !query.trim() ||
      query.length > 500 ||
      !!id !== !!versionId ||
      [id, versionId, department].some((value) => value !== undefined && typeof value !== 'string')
    )
      throw new BadRequestException('请输入有效的检索词和测试范围');
    return { citations: await this.knowledge.testSearch(query.trim(), id, versionId, department) };
  }

  @Get('dependencies')
  async dependencies(@Req() req: AuthedRequest) {
    this.requireManager(req);
    const [embedding, vector] = await Promise.all([
      this.embeddings.health(),
      this.vectors.health(),
    ]);
    return {
      embedding: { name: `Ollama · ${this.embeddings.model}`, ...embedding },
      milvus: { name: 'Milvus', ...vector },
      postgres: { name: 'PostgreSQL', ok: true, detail: '连接正常' },
      documents: await this.db.knowledgeDocument.count(),
    };
  }
}
