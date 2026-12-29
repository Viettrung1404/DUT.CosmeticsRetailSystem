import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Optional,
  Post,
  Res,
} from "@nestjs/common";
import { Public } from "@core/decorators/public.decorator";
import {
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  validateSync,
} from "class-validator";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Response } from "express";

const id = /^[a-zA-Z0-9_-]{1,128}$/;
const supplied = (_: unknown, v: unknown) => v !== undefined;
export class ChatDto {
  @Matches(id) requestId!: string;
  @ValidateIf(supplied) @Matches(id) threadId?: string;
  @ValidateIf(supplied)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  version?: number;
  @ValidateIf(supplied) @IsString() @Matches(/\S/) message?: string;
  @ValidateIf(supplied) @Matches(id) choiceId?: string;
}
export function fail(status: number, code: string): never {
  throw new HttpException({ code, message: code }, status);
}
export function parseChat(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (k) =>
        !["requestId", "threadId", "version", "message", "choiceId"].includes(
          k,
        ),
    )
  )
    fail(400, "INVALID_INPUT");
  const dto = Object.assign(new ChatDto(), value);
  if (
    validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length ||
    // Same UTF-16 limit as the BFF schema and HTML input.
    (dto.message !== undefined && dto.message.length > 1000) ||
    !!dto.message === !!dto.choiceId ||
    !!dto.threadId !== !!dto.version ||
    (dto.choiceId && !dto.threadId)
  )
    fail(400, "INVALID_INPUT");
  return dto;
}
export const SHOPPING = Symbol("isolated-shopping");
export interface Runtime {
  key: string;
  mode?: "test" | "live";
  run: (guest: string, body: ChatDto) => Promise<{ kind: string }>;
}

function subject(token: string, key: string) {
  const parts = token.split(".");
  const [scope, aud, guest, expiry, sig] = parts;
  const remaining = Number(expiry) - Date.now();
  if (
    parts.length !== 5 ||
    scope !== "public" ||
    aud !== "agent" ||
    !id.test(guest) ||
    !(remaining > 0 && remaining <= 60000) ||
    !/^[a-f0-9]{64}$/.test(sig)
  )
    fail(403, "INVALID_SESSION");
  const expected = createHmac("sha256", key)
    .update(parts.slice(0, 4).join("."))
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(sig, "hex")))
    fail(403, "INVALID_SESSION");
  return guest;
}
@Controller("agent/public")
export class ChatController {
  constructor(
    @Optional() @Inject(SHOPPING) private readonly runtime?: Runtime,
  ) {}
  @Public()
  @Post("chat")
  @HttpCode(200)
  async chat(
    @Body() raw: unknown,
    @Headers("x-agent-proof") token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Main live provider is server-configured. HTTP values cannot select a provider or mode.
    const live =
      this.runtime?.mode === "live" &&
      process.env.NODE_ENV !== "test" &&
      process.env.AGENT_PUBLIC_ENABLED === "1" &&
      this.runtime.key === process.env.AGENT_PUBLIC_KEY;
    if (
      (!live && process.env.NODE_ENV !== "test") ||
      !this.runtime ||
      this.runtime.key.length < 32
    )
      fail(503, "AGENT_DISABLED");
    const guest = subject(token || "", this.runtime.key);
    const result = await this.runtime.run(guest, parseChat(raw));
    res.status(result.kind === "processing" ? 202 : 200);
    return result;
  }
}
