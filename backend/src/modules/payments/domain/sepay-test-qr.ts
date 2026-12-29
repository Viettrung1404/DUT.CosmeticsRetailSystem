// Keep the stored payment unchanged. Only disclose the sandbox destination
// while the current demo account still matches the original payment attempt.
export function sepayTestQr(
  raw: string | null,
  snapshot: unknown,
  env: Record<string, string | undefined> = process.env,
) {
  if (!raw || !snapshot || typeof snapshot !== 'object') return raw;
  const attempt = snapshot as Record<string, unknown>;
  if (
    attempt.hostedTest !== true ||
    attempt.mode !== 'sandbox' ||
    env.SEPAY_MODE !== 'sandbox' ||
    env.SEPAY_HOSTED_TEST !== 'true' ||
    env.DEPLOYMENT_TIER !== 'demo' ||
    env.SEPAY_ENABLED !== 'true' ||
    !env.SEPAY_BANK_ACCOUNT_ID ||
    attempt.bankAccountId !== env.SEPAY_BANK_ACCOUNT_ID ||
    !env.SEPAY_ACCOUNT_NUMBER ||
    attempt.accountNumber !== env.SEPAY_ACCOUNT_NUMBER ||
    !env.SEPAY_BANK_CODE ||
    attempt.bank !== env.SEPAY_BANK_CODE
  ) return raw;
  try {
    const qr = JSON.parse(raw);
    if (
      qr?.hostedTest !== true || qr.mode !== 'sandbox' ||
      qr.amount !== attempt.amount || qr.content !== attempt.content
    ) return raw;
    return JSON.stringify({
      hostedTest: true,
      mode: 'sandbox',
      amount: qr.amount,
      content: qr.content,
      bank: attempt.bank,
      accountNumber: attempt.accountNumber,
    });
  } catch {
    return raw;
  }
}
