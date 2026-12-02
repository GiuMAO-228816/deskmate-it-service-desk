import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Post,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { Db } from './db';

export const COOKIE_NAME = 'deskmate_session';
const PUBLIC_KEY = 'deskmate:public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export type Actor = {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  title: string | null;
};

export type AuthedRequest = Request & { user?: Actor };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private db: Db,
  ) {}

  async canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = (req as Request & { cookies?: Record<string, string> }).cookies?.[COOKIE_NAME];
    if (!token) throw new UnauthorizedException('请先登录');
    let sub: string;
    try {
      sub = this.jwt.verify<{ sub: string }>(token).sub;
    } catch {
      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }
    // 每次请求回查数据库，角色与部门变更立即生效，不信任 token 中的权限声明。
    const user = await this.db.user.findUnique({
      where: { id: sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        title: true,
        status: true,
      },
    });
    if (!user || user.status !== 'active') throw new UnauthorizedException('账号不可用');
    req.user = user;
    return true;
  }
}

export function actor(req: AuthedRequest): Actor {
  if (!req.user) throw new UnauthorizedException('请先登录');
  return req.user;
}

export function canHandleTickets(user: Actor) {
  return user.role === Role.IT_AGENT || user.role === Role.ADMIN;
}

export function canManageKnowledge(user: Actor) {
  return user.role === Role.KM || user.role === Role.ADMIN;
}

class LoginDto {
  @IsEmail({}, { message: '请输入有效邮箱' })
  email!: string;

  @IsString()
  @MinLength(6, { message: '密码至少 6 位' })
  @MaxLength(72)
  password!: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private db: Db,
    private jwt: JwtService,
  ) {}

  @Public()
  @Post('login')
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.db.user.findUnique({ where: { email: body.email.toLowerCase() } });
    // 统一错误文案，避免通过响应差异枚举账号。
    if (!user) throw new UnauthorizedException('邮箱或密码不正确');
    const matched = await bcrypt.compare(body.password, user.passwordHash);
    if (!matched) throw new UnauthorizedException('邮箱或密码不正确');
    const token = this.jwt.sign({ sub: user.id });
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      path: '/',
      maxAge: 8 * 60 * 60 * 1000,
    });
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        title: user.title,
      },
    };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  me(@Req() req: AuthedRequest) {
    return { user: actor(req) };
  }
}
