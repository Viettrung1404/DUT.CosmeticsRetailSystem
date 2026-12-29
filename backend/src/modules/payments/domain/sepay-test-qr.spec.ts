import { sepayTestQr } from './sepay-test-qr';

const env = {
  SEPAY_MODE: 'sandbox',
  SEPAY_HOSTED_TEST: 'true',
  SEPAY_ENABLED: 'true',
  DEPLOYMENT_TIER: 'demo',
  SEPAY_BANK_ACCOUNT_ID: 'sandbox-id',
  SEPAY_BANK_CODE: 'ACB',
  SEPAY_ACCOUNT_NUMBER: '0123456789',
};
const demo = { hostedTest: true, mode: 'sandbox', amount: 319000, content: 'GU' + 'A'.repeat(32) };
const raw = JSON.stringify(demo);
const destination = { bank: env.SEPAY_BANK_CODE, accountNumber: env.SEPAY_ACCOUNT_NUMBER };
const snapshot = { ...demo, ...destination, bankAccountId: 'sandbox-id', accountName: 'Demo' };

it('adds only the matched test destination to existing hosted instructions', () => {
  expect(JSON.parse(sepayTestQr(raw, snapshot, env)!)).toEqual({ ...demo, ...destination });
  expect(sepayTestQr(null, snapshot, env)).toBeNull();
  expect(sepayTestQr(raw, null, env)).toBe(raw);
});

it.each([
  { mode: 'live' }, { hostedTest: false }, { bankAccountId: 'another' },
  { accountNumber: '111' }, { bank: 'other' }, { content: 'other' }, { amount: 1 },
])('does not mix accounts, modes or payments %j', (diff) => {
  expect(sepayTestQr(raw, { ...snapshot, ...diff }, env)).toBe(raw);
});

it.each(['SEPAY_MODE', 'DEPLOYMENT_TIER', 'SEPAY_HOSTED_TEST', 'SEPAY_ENABLED'])(
  'requires the sandbox deployment flag %s',
  (key) => expect(sepayTestQr(raw, snapshot, { ...env, [key]: undefined })).toBe(raw),
);
