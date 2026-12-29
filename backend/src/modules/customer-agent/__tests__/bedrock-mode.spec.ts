import { admission, type Approval } from '../bedrock-mode';
import { parseChat, ChatController } from '../chat.controller';

const target = {
  model: 'example',
  region: 'lab',
  project: 'local',
  profile: '',
  destinations: ['lab'],
};
const approved: Approval = {
  ...target,
  expires: 2000,
  iam: true,
  privacy: true,
  pricing: true,
  quota: true,
  any: true,
  converse: true,
  tools: true,
  account: true,
};
test('BR-01 off, malformed, fake and HTTP cannot enable the model or grant writes', async () => {
  const factory = jest.fn(() => 1);
  for (const mode of [undefined, '', 'wrong', 'off', 'fake', 'live']) {
    expect(admission({ mode, target }, 1000, factory)).toBeUndefined();
  }
  expect(factory).not.toHaveBeenCalled();
  expect(() => parseChat({ message: 'hi', requestId: 'id', mode: 'fake' })).toThrow();
  await expect(
    new ChatController().chat({ mode: 'live' }, 'fake', {} as any),
  ).rejects.toMatchObject({ status: 503 });
  expect(admission({ mode: 'fake', lab: true, target }, 1000, factory)).toBe(1);
});
test('BR-01 live requires exact reviewed destination and fresh explicit permission', () => {
  const factory = jest.fn(() => 1);
  const options = { mode: 'live', target, approval: approved, smoke: true };
  for (const flag of ['iam', 'privacy', 'pricing', 'quota', 'any', 'converse', 'tools', 'account'])
    expect(
      admission({ ...options, approval: { ...approved, [flag]: false } }, 1000, factory),
    ).toBeUndefined();
  for (const change of [
    { model: 'different' },
    { region: 'other' },
    { profile: 'shift' },
    { destinations: ['extra'] },
    { project: 'another' },
  ])
    expect(
      admission({ ...options, target: { ...target, ...change } }, 1000, factory),
    ).toBeUndefined();
  expect(admission({ ...options, smoke: false }, 1000, factory)).toBeUndefined();
  expect(admission(options, 2000, factory)).toBeUndefined();
  expect(factory).not.toHaveBeenCalled();
  expect(admission(options, 1000, factory)).toBe(1);
});
