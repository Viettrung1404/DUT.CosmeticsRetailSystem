import {
  BedrockRuntimeClient,
  type BedrockRuntimeClientConfig,
  ConverseCommand,
  type ConverseCommandInput,
} from "@aws-sdk/client-bedrock-runtime";
import { Readable } from "node:stream";
import { isDeepStrictEqual } from "node:util";
import type { Ledger, Stage } from "./bedrock-budget";
import { admission, type Access } from "./bedrock-mode";

import type { TurnScope } from "./conversations";
export type Scope = TurnScope & { enabled?: (stage: Stage) => boolean };
export type Settings = {
  storefront?: boolean;
  compactQuotes?: boolean;
  deterministic?: boolean;
  describeTools?: boolean;
  access: () => Access;
  ledger: Ledger;

  // Only the isolated CLI supplies this pair. Never resolve ambient AWS credentials there.
  staging?: () => Required<
    Pick<BedrockRuntimeClientConfig, "signer" | "requestHandler">
  >;
  fake?: (
    body: string,
    signal: AbortSignal,
  ) => Promise<{ status: number; body: unknown }>;
  testRetry?: boolean;
  observe?: (stage: Stage, event: string, value?: number) => void;
};
type Input = Pick<ConverseCommandInput, "messages" | "toolConfig" | "system">;

// Provider messages can contain principals and account IDs. Emit only a fixed hint.
function denialHint(message: string) {
  if (/service control policy|resource control policy/i.test(message))
    return "denyOrganization";
  if (
    /identity-based policy|permissions boundary|session policy/i.test(message)
  )
    return "denyIdentity";
  if (/free (?:tier|plan)|paid plan/i.test(message)) return "denyPlan";
  if (/payment method|billing/i.test(message)) return "denyBilling";
  if (/marketplace|subscription/i.test(message)) return "denySubscription";
  if (/inference profile|on.demand throughput|cross.region/i.test(message))
    return "denyInferenceMode";
  if (
    /geographic|unsupported (?:country|region)|location is not supported/i.test(
      message,
    )
  )
    return "denyLocation";
  if (/not available for (?:this|your) account/i.test(message))
    return "denyAccountModel";
  if (
    /your account|account (?:is|has|verification|activation)|aws support/i.test(
      message,
    )
  )
    return "denyAccount";
  if (/model access|access to (?:this |the )?model/i.test(message))
    return "denyModel";
  return "denyUnknown";
}

// Stage ceilings share the remaining turn time. Leave room for cancellation and settlement.
export const bedrockTimeouts = Object.freeze({
  route: 2100,
  explain: 2550,
  decision: 2300,
  policy: 2700,
  deliveryReserve: 400,
});
export type ModelPort = Pick<ConversePort, "send"> & {
  /** True only after a successful route in this exact turn. The ledger is authoritative. */
  hasRouted?(scope: Scope): boolean;
  readonly publicSources?: boolean;
  readonly compactQuotes?: boolean;
  readonly describeTools?: boolean;
  readonly timeouts?: { [K in keyof typeof bedrockTimeouts]: number };
};

export class ConversePort {
  get compactQuotes() {
    return this.options.compactQuotes === true;
  }
  get describeTools() {
    return this.options.describeTools === true;
  }
  get timeouts() {
    return this.options.storefront
      ? { ...bedrockTimeouts, route: 5000, explain: 4000 }
      : bedrockTimeouts;
  }
  constructor(private options: Settings) {}
  async send(
    scope: Scope,
    stage: Stage,
    body: Input,
    allowed: () => Promise<boolean> = async () => true,
  ) {
    const { ledger, fake, observe, testRetry } = this.options;
    const access = () => this.options.access();
    const cfg = JSON.parse(JSON.stringify(access())) as Access,
      target = cfg.target;
    const lab = cfg.mode === "fake";
    const stageMs = this.timeouts[stage];
    const deadline = Math.min(scope.deadline - 100, Date.now() + stageMs);
    const control = new AbortController();
    const event = (name: string, n?: number) => {
      try {
        observe?.(stage, name, n);
      } catch {
        /* Observability cannot change dispatch or settlement. */
      }
    };
    const deny = () => new Error("BEDROCK_UNAVAILABLE");
    const check = () => {
      if (
        control.signal.aborted ||
        (scope.enabled && !scope.enabled(stage)) ||
        Date.now() >= Math.min(deadline, scope.deadline) ||
        !isDeepStrictEqual(cfg, access()) ||
        !admission(cfg, Date.now(), () => true)
      )
        throw deny();
    };
    const verify = async () => {
      check();
      if (!(await scope.current()) || !(await allowed())) throw deny();
      check();
    };
    if (
      lab !== !!fake ||
      target.project !== "default" ||
      (!lab &&
        (testRetry ||
          process.env.NODE_ENV === "test" ||
          ledger.plan.key !== JSON.stringify(target)))
    )
      throw deny();
    if (stage === "explain" && "toolConfig" in body) throw deny();
    const input: ConverseCommandInput = {
      messages: body.messages,
      ...(body.system ? { system: body.system } : {}),
      ...(body.toolConfig ? { toolConfig: body.toolConfig } : {}),
      modelId: target.profile || target.model,
      inferenceConfig: {
        maxTokens: ledger.output(stage),
        ...(this.options.deterministic ? { temperature: 0 } : {}),
      },
    };
    const bytes = Buffer.byteLength(JSON.stringify(input));
    let id: string | undefined,
      transferred = false,
      entered = false,
      permit = false;
    const cleanup = async () => {
      if (id)
        await (
          transferred ? ledger.uncertain(id) : ledger.cancel(id, permit)
        ).catch(() => undefined);
    };
    const execute = async () => {
      await verify();
      id = await ledger.reserve(scope.id, scope.guest, stage, bytes, deadline);
      await verify();
      // The client belongs to one stage. The guard sits under SDK retry middleware.
      const staging = !lab && this.options.staging?.();
      const client = new BedrockRuntimeClient({
        region: target.region,
        maxAttempts: lab && testRetry ? 2 : 1,
        retryMode: "standard",
        requestHandler: staging
          ? staging.requestHandler
          : { connectionTimeout: 250, requestTimeout: stageMs },
        ...(staging ? { signer: staging.signer } : {}),
        ...(lab || staging
          ? { credentials: { accessKeyId: "test", secretAccessKey: "test" } }
          : {}),
      });
      const handler = client.config.requestHandler;
      const original = handler.handle.bind(handler);
      handler.handle = async (request, options) => {
        event("handler");
        if (entered) throw deny();
        entered = true;
        const raw = ArrayBuffer.isView(request.body)
          ? Buffer.from(
              request.body.buffer,
              request.body.byteOffset,
              request.body.byteLength,
            ).toString("utf8")
          : request.body;
        if (
          typeof raw !== "string" ||
          Buffer.byteLength(raw) > 16384 ||
          request.protocol !== "https:" ||
          request.hostname !==
            "bedrock-runtime." + target.region + ".amazonaws.com"
        )
          throw deny();
        await verify();
        while (!(await ledger.start(id!, deadline))) {
          await new Promise((r) => setTimeout(r, 5));
          await verify();
        }
        permit = true;
        // Once the permit is durable a crash is indistinguishable from a send.
        await verify();
        await ledger.confirm(id!, deadline);
        check();
        transferred = true;
        event("transfer");
        if (!lab) {
          const reply = await original(request, options);
          event("httpStatus", reply.response.statusCode);
          return reply;
        }
        const result = await fake!(raw, control.signal);
        event("httpStatus", result.status);
        return {
          response: {
            statusCode: result.status,
            headers: { "content-type": "application/json" },
            body: Readable.from([Buffer.from(JSON.stringify(result.body))]),
          },
        };
      };
      try {
        check();
        event("send");
        const response = await client.send(new ConverseCommand(input), {
          abortSignal: control.signal,
        });
        if (!transferred || !response.usage) throw deny();
        await ledger.settle(id, response.usage);
        event(
          response.stopReason === "tool_use"
            ? "toolUseStop"
            : response.stopReason === "end_turn"
              ? "endTurn"
              : "otherStop",
        );
        event(
          "tools",
          response.output?.message?.content?.filter((b) => b.toolUse).length ??
            0,
        );
        event("inputTokens", response.usage.inputTokens);
        event("outputTokens", response.usage.outputTokens);
        event("attempts", response.$metadata.attempts);
        if (
          response.$metadata.httpStatusCode !== 200 ||
          response.$metadata.attempts !== 1
        )
          throw deny();
        await verify();
        return response;
      } finally {
        client.destroy();
      }
    };
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            control.abort();
            event("abort");
            reject(deny());
          },
          Math.max(0, deadline - Date.now()),
        );
      });
      const job = execute().catch(async (error: unknown) => {
        const code = error instanceof Error ? error.name : "";
        if (transferred && code === "ValidationException")
          event("validationError");
        if (
          transferred &&
          code === "AccessDeniedException" &&
          error instanceof Error
        ) {
          event(denialHint(error.message));
          if (/contact aws sales/i.test(error.message)) event("salesContact");
          // These can coexist. For instance a denied account may also require a support case.
          if (/aws support|support (?:center|case|ticket)/i.test(error.message))
            event("supportRequested");
          if (
            /not authorized to (?:invoke|perform|access|use)/i.test(
              error.message,
            )
          )
            event("notAuthorized");
          if (
            /verify|verification|validate your|validating/i.test(error.message)
          )
            event("verification");
          if (/agreement|terms of use|use case/i.test(error.message))
            event("terms");
          if (/upgrade|paid (?:plan|account)/i.test(error.message))
            event("upgrade");
          if (/wait|try again later|temporar|pending/i.test(error.message))
            event("pending");
          if (
            /unsupported|not (?:available|supported)|unavailable/i.test(
              error.message,
            )
          )
            event("unavailable");
          if (/explicit deny/i.test(error.message)) event("explicitDeny");
          if (/project[ :/]/i.test(error.message)) event("project");
        }
        event(
          !transferred
            ? "blocked"
            : code === "ThrottlingException"
              ? "throttled"
              : code === "AccessDeniedException"
                ? "denied"
                : "transportError",
        );
        await cleanup();
        throw deny();
      });
      return await Promise.race([job, timeout]);
    } catch {
      if (control.signal.aborted) void cleanup();
      control.abort();
      event("failure");
      throw deny();
    } finally {
      clearTimeout(timer);
      event("ms", Date.now() - started);
    }
  }
}
