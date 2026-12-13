// Единый формат ошибок API: { error: { code, message, details? } }
export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', msg, details);
export const unauthorized = (msg = 'Требуется аутентификация') =>
  new AppError(401, 'UNAUTHORIZED', msg);
export const forbidden = (msg = 'Недостаточно прав') => new AppError(403, 'FORBIDDEN', msg);
export const notFound = (msg = 'Ресурс не найден') => new AppError(404, 'NOT_FOUND', msg);
export const conflict = (msg: string) => new AppError(409, 'CONFLICT', msg);
