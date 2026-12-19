import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { RequestWithContext } from '../middleware/request-id.middleware';

export interface EnvelopeBypass<T> {
  __envelope: true;
  data: T;
  meta?: Record<string, unknown>;
}

export function withMeta<T>(data: T, meta: Record<string, unknown>): EnvelopeBypass<T> {
  return { __envelope: true, data, meta };
}

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithContext>();
    const requestId = req?.requestId ?? 'unknown';

    // Leave health probes unwrapped if desired? Actually wrapping /api/* consistently,
    // while letting raw /health/* stay standard JSON too — both are easy to inspect.
    return next.handle().pipe(
      map((payload: unknown) => {
        if (
          payload &&
          typeof payload === 'object' &&
          '__envelope' in payload &&
          (payload as EnvelopeBypass<unknown>).__envelope === true
        ) {
          const wrapped = payload as EnvelopeBypass<unknown>;
          return {
            success: true,
            data: wrapped.data,
            meta: {
              ...wrapped.meta,
              requestId,
              timestamp: new Date().toISOString(),
            },
          };
        }

        return {
          success: true,
          data: payload,
          meta: {
            requestId,
            timestamp: new Date().toISOString(),
          },
        };
      }),
    );
  }
}
