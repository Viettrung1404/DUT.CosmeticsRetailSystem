import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createClient } from "redis";
import { ApiError } from "@/shared/api/errors";

export interface SessionStore {
  get<T>(id: string): Promise<T | null>;
  create(id: string, value: unknown, expiresAt: number): Promise<void>;
  remove(id: string): Promise<void>;
  lock(id: string, owner: string, ttl: number): Promise<boolean>;
  release(id: string, owner: string): Promise<void>;
  cas(
    id: string,
    owner: string,
    version: number,
    value: unknown,
    expiresAt: number,
  ): Promise<boolean>;
}
export const opaqueId = () => randomBytes(32).toString("hex");
export const validId = (id: string | undefined): id is string => !!id && /^[a-f0-9]{64}$/.test(id);

let client: ReturnType<typeof createClient> | undefined;
let connecting: Promise<unknown> | undefined;
async function redis() {
  if (!process.env.SESSION_REDIS_URL) throw new ApiError(503, "SESSION_UNAVAILABLE");
  if (
    process.env.NODE_ENV === "production" &&
    !process.env.SESSION_REDIS_URL.startsWith("rediss://")
  )
    throw new ApiError(503, "SESSION_UNAVAILABLE");
  if (!client) {
    client = createClient({
      url: process.env.SESSION_REDIS_URL,
      disableOfflineQueue: true,
      commandOptions: { timeout: 2000 },
      socket: { connectTimeout: 2000, reconnectStrategy: false },
    });
    client.on("error", () => {
      /* Never log credentials or session contents. */
    });
  }
  if (connecting) await connecting;
  if (!client.isOpen) {
    connecting ??= client.connect().finally(() => {
      connecting = undefined;
    });
    await connecting;
  }
  return client;
}
export async function closeSessionStore() {
  if (client?.isOpen) await client.close();
  client = undefined;
}
// The additional index exists only in the isolated order lab. No account data
// or credential is placed in the private conversation store.
const unlinkOrders = `
local binding = redis.call('GET', KEYS[1]..':orders')
if binding then
  local idx=redis.call('GET',binding..':index')
  if idx then redis.call('HDEL',idx,binding) end
  redis.call('DEL',binding,binding..':box',binding..':index',KEYS[1]..':orders')
end
`;
function orderLab() {
  return (
    process.env.NODE_ENV !== "production" &&
    (process.env.AGENT_ORDER_LAB === "1" || process.env.AGENT_WISHLIST_LAB === "1")
  );
}
function webKey(id: string) {
  const prefix = process.env.SESSION_KEY_PREFIX || "glowup:web:session:";
  if (!/^[a-zA-Z0-9:_-]+:$/.test(prefix)) throw new ApiError(503, "SESSION_UNAVAILABLE");
  return `${prefix}{${createHash("sha256").update(id).digest("hex")}}`;
}
export async function bindOrderSession(
  id: string,
  value: { version: number; accessToken: string; expiresAt: number },
  key: string,
) {
  if (!orderLab() || !validId(id)) throw new ApiError(401, "SESSION_EXPIRED");
  const name =
    "orders:" +
    createHmac("sha256", key)
      .update("web:" + value.accessToken)
      .digest("hex");
  const client = await redis();
  const ok = await client.eval(
    `
    local raw=redis.call('GET',KEYS[1])
    if not raw then return 0 end
    local current=cjson.decode(raw)
    if current.version~=tonumber(ARGV[1]) or current.state~='active' then return 0 end
    local link=redis.call('GET',KEYS[1]..':orders')
    if link and link~=KEYS[2] then return 0 end
    if not link then
      if redis.call('EXISTS',KEYS[2])==1 then return 0 end
      redis.call('SET',KEYS[1]..':orders',KEYS[2],'PXAT',ARGV[2])
      redis.call('SET',KEYS[2],ARGV[3],'PXAT',ARGV[2])
    end
    return redis.call('EXISTS',KEYS[2])
  `,
    {
      keys: [webKey(id), name],
      arguments: [String(value.version), String(value.expiresAt), opaqueId()],
    },
  );
  if (ok !== 1) throw new ApiError(401, "SESSION_EXPIRED");
}
const casScript = `
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
local current = redis.call('GET', KEYS[1])
if not current or cjson.decode(current).version ~= tonumber(ARGV[2]) then return 0 end
if ARGV[5]=='1' then ${unlinkOrders} end
redis.call('SET', KEYS[1], ARGV[3], 'PXAT', ARGV[4])
return 1`;
const releaseScript = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`;

export function createRedisStore(): SessionStore {
  const prefix = process.env.SESSION_KEY_PREFIX || "glowup:web:session:";
  if (!/^[a-zA-Z0-9:_-]+:$/.test(prefix)) throw new ApiError(503, "SESSION_UNAVAILABLE");
  const key = webKey;
  async function run<T>(
    fn: (connection: Awaited<ReturnType<typeof redis>>) => Promise<T>,
  ): Promise<T> {
    try {
      return await fn(await redis());
    } catch {
      throw new ApiError(503, "SESSION_UNAVAILABLE");
    }
  }
  return {
    get: <T>(id: string) =>
      run(async (c) => {
        const raw = await c.get(key(id));
        return raw ? (JSON.parse(raw) as T) : null;
      }),
    create: (id, value, expiresAt) =>
      run(async (c) => {
        if (
          (await c.set(key(id), JSON.stringify(value), {
            expiration: { type: "PXAT", value: expiresAt },
            condition: "NX",
          })) !== "OK"
        )
          throw new Error("collision");
      }),
    remove: (id) =>
      run(async (c) => {
        if (orderLab())
          await c.eval(unlinkOrders + " return redis.call('DEL',KEYS[1])", {
            keys: [key(id)],
            arguments: [],
          });
        else await c.del(key(id));
      }),
    lock: (id, owner, ttl) =>
      run(
        async (c) =>
          (await c.set(`${key(id)}:lock`, owner, {
            expiration: { type: "PX", value: ttl },
            condition: "NX",
          })) === "OK",
      ),
    release: (id, owner) =>
      run(async (c) => {
        await c.eval(releaseScript, { keys: [`${key(id)}:lock`], arguments: [owner] });
      }),
    cas: (id, owner, version, value, expiresAt) =>
      run(
        async (c) =>
          (await c.eval(casScript, {
            keys: [key(id), `${key(id)}:lock`],
            arguments: [
              owner,
              String(version),
              JSON.stringify(value),
              String(expiresAt),
              orderLab() ? "1" : "0",
            ],
          })) === 1,
      ),
  };
}
