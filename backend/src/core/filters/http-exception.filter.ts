import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ERROR_MESSAGES_VI } from './error-messages.vi';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    // This branch must run before validation details or raw exceptions reach the logger.
    if (/\/agent\/(?:chat|wishlist\/chat|confirm|cancel)\/?$/i.test(request.path)) {
      response.setHeader('Cache-Control', 'private, no-store');
      const s = exception instanceof HttpException ? exception.getStatus() : 503;
      const body = exception instanceof HttpException ? exception.getResponse() : null;
      const code = body && typeof body === 'object' && 'code' in body ? body.code : '';
      const safe: Record<number, string> = {
        400: 'INVALID_INPUT', 401: 'SESSION_EXPIRED', 403: 'CUSTOMER_REQUIRED',
        404: 'ORDER_UNAVAILABLE', 409: code === 'REQUEST_CONFLICT' ? code : 'TURN_CONFLICT',
        413: 'BODY_TOO_LARGE', 429: 'RATE_LIMITED',
        503: code === 'TURN_UNCERTAIN' || code === 'AGENT_DISABLED' ? code : 'SESSION_UNAVAILABLE',
      };
      if (!/\/agent\/chat\/?$/i.test(request.path)) {
        safe[404]='DRAFT_UNAVAILABLE';
        safe[410]='DRAFT_EXPIRED';
        safe[409]=['ALREADY_CONFIRMED','CANCELLED','SUPERSEDED','REQUEST_CONFLICT','PRODUCT_CHANGED','KEY_CONFLICT'].includes(String(code))?String(code):'TURN_CONFLICT';
      }
      return response.status(safe[s] ? s : 503).json({ code: safe[s] ?? safe[503] });
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | object = 'Đã xảy ra lỗi, vui lòng thử lại sau';
    let code: string | undefined;
    let details: Record<string, unknown> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse &&
        'code' in exceptionResponse
      ) {
        code = String(exceptionResponse['code']);
        if ('min' in exceptionResponse && 'max' in exceptionResponse)
          details = {
            min: exceptionResponse['min'],
            max: exceptionResponse['max'],
          };
      }
      message =
        typeof exceptionResponse === 'object' && exceptionResponse && 'message' in exceptionResponse
          ? (exceptionResponse as any).message
          : exceptionResponse;
      if (typeof message === 'string' && ERROR_MESSAGES_VI[message]) {
        code ??= message;
        message = ERROR_MESSAGES_VI[message];
      } else if (Array.isArray(message)) {
        message = message.map((item) =>
          typeof item === 'string' ? ERROR_MESSAGES_VI[item] ?? item : item,
        );
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled Error: ${exception.message}`,
        exception.stack,
      );
      message = 'Đã xảy ra lỗi, vui lòng thử lại sau';
    }

    const formattedMessage = Array.isArray(message)
      ? message.join(', ')
      : message;

    // Body-parser and validation failures occur before the callback controller.
    // Preserve native protocols on these routes as well.
    const path = request.path.replace(/\/$/, '');
    if (path.endsWith('/payments/momo/ipn'))
      return response.status(status >= 500 ? 503 : 400).end();
    if (path.endsWith('/payments/zalopay/callback'))
      return status >= 500
        ? response.status(503).end()
        : response
            .status(200)
            .json({ return_code: 2, return_message: 'Thất bại' });
    if (path.endsWith('/payments/vnpay/ipn'))
      return response.status(200).json({
        RspCode: status >= 500 ? '99' : '97',
        Message: 'Callback rejected',
      });

    response.status(status).json({
      statusCode: status,
      success: false,
      message: formattedMessage,
      ...(code ? { code } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
      ...(details ? { details } : {}),
    });
  }
}
