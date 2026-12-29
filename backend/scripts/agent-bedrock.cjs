'use strict';
// Single-operator P15 smoke. No Nest bootstrap, dotenv, profile fallback or raw error output.
const { execFileSync } = require('node:child_process');
const { readFileSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { Agent } = require('node:https');
const { connect } = require('node:tls');
const { once } = require('node:events');
const backend = resolve(__dirname, '..');
const host = 'bedrock-runtime.us-east-2.amazonaws.com';

function check(ok) {
  if (!ok) throw Error('STOP');
}

function cli(home, args) {
  check(/^\/tmp\/glowup-p15-cli\.[a-zA-Z0-9]{8}$/.test(home));
  const bytes = execFileSync(
    resolve(process.env.SystemRoot, 'System32/wsl.exe'),
    [
      '-d',
      'Ubuntu',
      '--exec',
      'env',
      '-i',
      'HOME=' + home,
      'PATH=/usr/bin:/bin',
      'AWS_MAX_ATTEMPTS=1',
      'AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=true',
      'AWS_EC2_METADATA_DISABLED=true',
      home + '/aws/dist/aws',
      '--profile',
      'glowup-p15',
      '--no-cli-pager',
      '--output',
      'json',
      '--region',
      'us-east-2',
      '--cli-connect-timeout',
      '5',
      '--cli-read-timeout',
      '10',
      ...args,
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 },
  );
  try {
    return JSON.parse(bytes.toString('utf8'));
  } finally {
    bytes.fill(0);
  }
}

function scoped(signer, active, maxCalls = 4) {
  let count = 0;
  return {
    async sign(request, options) {
      const raw = ArrayBuffer.isView(request.body)
        ? Buffer.from(request.body.buffer, request.body.byteOffset, request.body.byteLength)
        : Buffer.from(request.body);
      check(
        active() &&
          count < maxCalls &&
          count < 4 &&
          request.method === 'POST' &&
          request.protocol === 'https:' &&
          request.hostname === host &&
          (!request.port || request.port === 443) &&
          request.headers.host === host &&
          !Object.keys(request.query ?? {}).length &&
          request.path === '/model/amazon.nova-lite-v1%3A0/converse' &&
          (options.signingRegion === undefined || options.signingRegion === 'us-east-2') &&
          (options.signingService === undefined || options.signingService === 'bedrock') &&
          raw.length > 0 &&
          raw.length <= 2048 &&
          JSON.parse(raw.toString('utf8')).inferenceConfig.maxTokens ===
            (maxCalls > 1 && count === maxCalls - 1 ? 1024 : 256),
      );
      count++;
      return signer.sign(request, {
        ...options,
        signingRegion: 'us-east-2',
        signingService: 'bedrock',
      });
    },
  };
}

async function main() {
  if (process.argv.length === 2) {
    console.log(
      JSON.stringify({
        provider: 'Bedrock',
        mode: 'offline',
        enabled: false,
        attempts: 0,
      }),
    );
    return;
  }
  const flag = process.argv[2];
  check(
    process.argv.length === 3 &&
      [
        '--preflight',
        '--live',
        '--check-a1',
        '--diagnose-a1',
        '--check-followup',
        '--followup',
        '--check-latency',
        '--latency',
        '--check-ordered',
        '--ordered',
        '--sizes',
        '--check-sizes',
        '--quote',
        '--check-quote',
        '--check-continuous',
        '--continuous',
        '--check-delivery',
        '--delivery',
      ].includes(flag) &&
      !process.stdin.isTTY &&
      !process.env.NODE_OPTIONS &&
      !process.env.NODE_DEBUG &&
      !process.env.NODE_EXTRA_CA_CERTS &&
      process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' &&
      process.env.NODE_ENV !== 'test',
  );
  process.chdir(backend);
  for (const k of Object.keys(process.env)) {
    if (!/^(systemroot|windir|path|temp|tmp|pathext|comspec|userprofile|localappdata)$/i.test(k))
      delete process.env[k];
  }
  Object.assign(process.env, {
    NODE_ENV: 'staging',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
    AWS_CONFIG_FILE: 'NUL',
    AWS_SHARED_CREDENTIALS_FILE: 'NUL',
  });
  require('ts-node/register/transpile-only');
  require('tsconfig-paths').register({
    baseUrl: backend,
    paths: require('../tsconfig.json').compilerOptions.paths,
    addMatchAll: false,
  });
  const { approved, smoke, matchesPrior } = require('./bedrock-staging.ts');
  const { home, salt, digest, review } = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  const phase =
    flag === '--diagnose-a1' || flag === '--check-a1'
      ? 'diagnose'
      : flag === '--live' || flag === '--preflight'
        ? 'full'
        : flag.replace(/^--(check-)?/, '');
  const steps = [
    ['full', 'once', 'denied'],
    ['diagnose', 'a1-403', 'success'],
    ['followup', 'a2-a4', 'timeout'],
    ['latency', 'a2-a4-latency', 'wrong-card'],
    ['ordered', 'a2-a4-ordered', 'multi'],
    ['sizes', 'a2-a4-sizes', 'fenced'],
    ['quote', 'a4-quote', 'quoted'],
    ['continuous', 'continuous', 'late'],
    ['delivery', 'delivery'],
  ];
  const current = steps.findIndex(([key]) => key === phase);
  check(current >= 0);
  const journal = (suffix) => resolve(backend, '../.tmp/bedrock-p15-' + suffix + '.jsonl');
  const path = journal(steps[current][1]);
  const { bedrockTimeouts } = require('../src/modules/customer-agent/bedrock-transport.ts');
  const verified = () =>
    approved(review, Date.now(), phase) &&
    (phase !== 'delivery' ||
      matchesPrior(
        resolve(
          backend,
          '../docs/3-planning/customer-agent/evidence/add-bedrock-staging-smoke/continuous-usage.json',
        ),
        'usage',
      )) &&
    steps
      .slice(0, current)
      .every(([, suffix, expected]) => matchesPrior(journal(suffix), expected));
  check(verified() && !existsSync(path) && /^[A-Fa-f0-9]{32}$/.test(salt));
  const session = cli(home, ['configure', 'export-credentials', '--format', 'process']);
  check(
    session.AccessKeyId &&
      session.SecretAccessKey &&
      session.SessionToken &&
      Date.parse(session.Expiration) > Date.now() + 60000,
  );
  const id = cli(home, ['sts', 'get-caller-identity']);
  check(
    createHash('sha256')
      .update(salt + id.Arn)
      .digest('hex') === digest,
  );
  const status = cli(home, [
    'bedrock',
    'get-foundation-model-availability',
    '--model-id',
    review.model,
  ]);
  check(
    status.authorizationStatus === 'AUTHORIZED' &&
      status.regionAvailability === 'AVAILABLE' &&
      status.entitlementAvailability === 'AVAILABLE' &&
      status.agreementAvailability.status === 'AVAILABLE',
  );
  const data = cli(home, [
    'bedrock',
    'get-model-invocation-logging-configuration',
    '--query',
    '{enabled:loggingConfig.textDataDeliveryEnabled}',
  ]);
  check(data.enabled === null || data.enabled === false);
  check(verified());
  if (flag === '--preflight' || flag.startsWith('--check-')) {
    console.log(
      JSON.stringify({
        provider: 'Bedrock',
        mode: 'preflight',
        temporary: true,
        enabled: false,
        attempts: 0,
      }),
    );
    return;
  }
  const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
  const { NodeHttpHandler } = require('@smithy/node-http-handler');
  const auth = new BedrockRuntimeClient({
    region: review.region,
    maxAttempts: 1,
    credentials: {
      accessKeyId: session.AccessKeyId,
      secretAccessKey: session.SecretAccessKey,
      sessionToken: session.SessionToken,
    },
  });
  // Prepare just TLS. No HTTP, authorization header or model request until ledger admission.
  const socket = connect({
    host,
    port: 443,
    servername: host,
    rejectUnauthorized: true,
  });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const handler = new NodeHttpHandler({
    httpsAgent: agent,
    connectionTimeout: 250,
    requestTimeout: Math.max(bedrockTimeouts.route, bedrockTimeouts.explain),
  });
  let open = true;
  try {
    await once(socket, 'secureConnect', { signal: AbortSignal.timeout(5000) });
    check(socket.authorized);
    agent.createConnection = (opts) => {
      check(opts.host === host && !socket.destroyed && open);
      open = false;
      return socket;
    };
    const active = () => verified() && Date.parse(session.Expiration) > Date.now() + 5000;
    const signer = scoped(await auth.config.signer(), active, review.maxCalls);
    // Each stage still has its own SDK client. The CLI owns the shared TLS connection.
    const staging = () => ({
      signer,
      requestHandler: {
        metadata: handler.metadata,
        handle: handler.handle.bind(handler),
      },
    });
    const report = await smoke(path, { review, staging }, phase);
    console.log(JSON.stringify(report));
    if (report.error) process.exitCode = 1;
  } finally {
    handler.destroy();
    agent.destroy();
    socket.destroy();
    auth.destroy();
  }
}
module.exports = { scoped };
if (require.main === module)
  main().catch(() => {
    console.error(
      JSON.stringify({
        enabled: false,
        error: 'PREFLIGHT_OR_RUN_FAILED',
        checkJournal: true,
      }),
    );
    process.exitCode = 1;
  });
