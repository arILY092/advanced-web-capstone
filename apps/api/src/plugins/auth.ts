import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@prisma/client';
import { forbidden, unauthorized } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

export const AUTH_COOKIE = 'access_token';

export interface JwtUser {
  sub: string;
  role: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtUser;
    user: JwtUser;
  }
}

// Проверка JWT из httpOnly-cookie + проверка, что пользователь всё ещё активен
// (блокировка админом действует сразу, а не после истечения токена).
export async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
  try {
    await req.jwtVerify({ onlyCookie: true });
  } catch {
    throw unauthorized();
  }
  const user = await prisma.user.findUnique({
    where: { id: req.user.sub },
    select: { isActive: true, role: true },
  });
  if (!user || !user.isActive) throw unauthorized('Учётная запись недоступна');
  req.user.role = user.role;
}

export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await authenticate(req, reply);
    if (!roles.includes(req.user.role)) throw forbidden();
  };
}
