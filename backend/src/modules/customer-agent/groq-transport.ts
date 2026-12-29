import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import type { ConversePort } from './bedrock-transport';

export const groqModel = 'openai/gpt-oss-20b';
export const groqUrl = 'https://api.groq.com/openai/v1/chat/completions';
export const maxOutput = 256;
export type Measurement = {
  proposed?: string;
  status?: number;
  input?: number;
  output?: number;
  error?: string;
  latencyMs?: number;
};
type Send = ConversePort['send'];
type Access = {
  expires: number;
  // The caller must durably reserve the attempt before releasing the credential.
  reserve: (state: unknown, bytes: number) => string;
  active: () => boolean;
  measurement: () => Measurement;
};

export function groqRequest(body: Parameters<Send>[2]) {
  const question = body.messages?.[0];
  if (
    body.messages?.length !== 1 ||
    question?.role !== 'user' ||
    question.content?.length !== 1 ||
    !question.content[0].text ||
    body.system?.length !== 1 ||
    !body.system[0].text ||
    !body.toolConfig?.tools?.length
  )
    throw Error('UNSAFE_REQUEST');
  return {
    model: groqModel,
    messages: [
      { role: 'system', content: body.system[0].text },
      { role: 'user', content: question.content[0].text },
    ],
    tools: body.toolConfig.tools.map(({ toolSpec }) => {
      const name = toolSpec?.name;
      if (
        !name ||
        !['decline', 'clarify', 'search_products', 'check_stock', 'search_policy'].includes(name) ||
        !toolSpec.inputSchema?.json
      )
        throw Error('UNSAFE_TOOL');
      // The enum alone does not say which Vietnamese price bounds are inclusive.
      const description =
        name === 'search_products'
          ? 'Tìm sản phẩm. query là loại sản phẩm. limit là số sản phẩm. Với op, “dưới” dùng LT (<), “tối đa” dùng LTE (≤). vnd là số nguyên đồng, k/nghìn/ngàn nhân 1000. Giữ nguyên mốc giá.'
          : undefined;
      return {
        type: 'function',
        function: { name, description, parameters: toolSpec.inputSchema.json },
      };
    }),
    tool_choice: 'required',
    parallel_tool_calls: false,
    reasoning_effort: 'low',
    max_completion_tokens: maxOutput,
  };
}

// Only the isolated staging composition supplies this port. No SDK retries or redirects.
export class GroqPort implements Pick<ConversePort, 'send'> {
  constructor(private readonly access: Access) {}
  send: Send = async (
    scope,
    stage,
    body,
    allowed = async () => true,
  ): Promise<ConverseCommandOutput> => {
    const m = this.access.measurement();
    const start = Date.now();
    const deadline = Math.min(start + 800, scope.deadline - 100, this.access.expires);
    const check = () => {
      if (
        stage !== 'route' ||
        Date.now() >= deadline ||
        !this.access.active() ||
        (scope.enabled && !scope.enabled('route'))
      )
        throw Error('DISABLED');
    };
    let error = 'BLOCKED';
    let signal: AbortSignal | undefined;
    try {
      check();
      const request = groqRequest(body);
      const json = JSON.stringify(request);
      if (!(await scope.current()) || !(await allowed())) throw Error('DISABLED');
      check();
      signal = AbortSignal.timeout(deadline - Date.now());
      const key = this.access.reserve(
        JSON.parse(request.messages[1].content),
        Buffer.byteLength(json),
      );
      check();
      error = 'NETWORK';
      const response = await fetch(groqUrl, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: json,
        redirect: 'error',
        signal,
      });
      m.status = response.status;
      if (response.status !== 200) {
        error = 'HTTP_' + response.status;
        await response.body?.cancel();
        throw Error();
      }
      error = 'INVALID_RESPONSE';
      // Ignore all free text, reasoning, headers and provider diagnostics.
      const result = await response.json();
      check();
      const { prompt_tokens: i, completion_tokens: o, total_tokens: total } = result?.usage ?? {};
      if (
        !Number.isSafeInteger(i) ||
        i < 1 ||
        !Number.isSafeInteger(o) ||
        o < 0 ||
        i + o !== total
      ) {
        error = 'BAD_USAGE';
        throw Error();
      }
      m.input = i;
      m.output = o;
      if (i > 4000 || o > maxOutput) {
        error = 'TOKEN_LIMIT';
        throw Error();
      }
      if (result.model !== groqModel) {
        error = 'WRONG_MODEL';
        throw Error();
      }
      const choice = result.choices?.[0];
      const msg = choice?.message;
      const calls = msg?.tool_calls;
      if (
        !Array.isArray(result.choices) ||
        result.choices.length !== 1 ||
        choice.finish_reason !== 'tool_calls' ||
        msg?.role !== 'assistant' ||
        msg.content ||
        !Array.isArray(calls) ||
        calls.length !== 1 ||
        calls[0]?.type !== 'function'
      )
        throw Error();
      const fn = calls[0].function;
      if (
        !request.tools.some((t) => t.function.name === fn?.name) ||
        typeof fn.arguments !== 'string' ||
        fn.arguments.length > 2048
      )
        throw Error();
      m.proposed = fn.name;
      const input = JSON.parse(fn.arguments);
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.prototype.hasOwnProperty.call(input, 'tool')
      )
        throw Error();
      if (!(await scope.current()) || !(await allowed())) throw Error();
      check();
      return {
        $metadata: { httpStatusCode: 200, attempts: 1 },
        metrics: { latencyMs: Date.now() - start },
        stopReason: 'tool_use',
        usage: { inputTokens: i, outputTokens: o, totalTokens: total },
        output: {
          message: {
            role: 'assistant',
            content: [{ toolUse: { toolUseId: 'route', name: fn.name, input } }],
          },
        },
      };
    } catch {
      m.error = signal?.aborted || Date.now() >= deadline ? 'TIMEOUT' : error;
      throw Error('GROQ_UNAVAILABLE');
    } finally {
      m.latencyMs = Date.now() - start;
    }
  };
}
