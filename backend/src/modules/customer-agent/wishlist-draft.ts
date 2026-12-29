import { fail } from './chat.controller';
import { folded } from './routing';
export const OPEN_WISH = 'Mở lưu yêu thích';
export function wishIntent(message: string) {
  const match = /^luu san pham thu (nhat|mot|hai|ba|[123])(?: cho (?:minh|toi))?[.!?]?$/.exec(
    folded(message),
  );
  if (!match) return null;
  const ordinal = match[1];
  return {
    index: ['nhat', 'mot', '1'].includes(ordinal) ? 0 : ['hai', '2'].includes(ordinal) ? 1 : 2,
  };
}

export function checkDeadline(now: number, expiry: number) {
  if (!(now < expiry)) fail(410, 'DRAFT_EXPIRED');
}
