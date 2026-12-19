import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiErrorDetail } from '@anexticket/shared';

export class AppException extends HttpException {
  public readonly code: string;
  public readonly details: ApiErrorDetail[];

  constructor(
    code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    details: ApiErrorDetail[] = [],
  ) {
    super({ code, message, details }, status);
    this.code = code;
    this.details = details;
  }
}
