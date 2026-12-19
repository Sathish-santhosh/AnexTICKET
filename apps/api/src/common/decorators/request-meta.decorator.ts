import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RequestWithContext } from '../middleware/request-id.middleware';
import { RequestMeta } from '../types/auth-principal';

/**
 * Extracts normalized request correlation metadata (IP, User-Agent, Request ID)
 * cleanly without duplicating header parsing across controllers (DRY).
 */
export const ReqMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMeta => {
    const req = ctx.switchToHttp().getRequest<RequestWithContext>();
    const forwarded = req.header('x-forwarded-for');
    const ipAddress = forwarded ? forwarded.split(',')[0].trim() : req.ip || 'unknown';
    return {
      requestId: req.requestId ?? 'unknown',
      ipAddress,
      userAgent: req.header('user-agent') ?? 'unknown',
    };
  },
);
