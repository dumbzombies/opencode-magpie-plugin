import type { Plugin as TuiPlugin } from "@opencode/plugin/tui"
import { TUI_ID } from "./ids.js"
import { rpcDefinition, type MagpieRpcResult } from "./rpc.js"

export { TUI_ID as id } from "./ids.js"
export type { MagpieRpcResult } from "./rpc.js"

export type V2TuiContext = TuiPlugin.Context

// The host exposes RPC as a factory: `client.rpc(definition)` returns a typed
// client whose methods map to `rpc.call` internally. The server plugin may still
// be starting up on the first call of a session; see `call()` for the retry.
interface RpcClient {
  run(input: { arg: string }): Promise<MagpieRpcResult>
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message
  }
  return "unknown error"
}

function client(ctx: V2TuiContext): RpcClient {
  return ctx.client.rpc(rpcDefinition) as unknown as RpcClient
}

// The server plugin can still be loading right after boot, so the host answers
// "RPC is unavailable" for an id that appears a moment later. Retry briefly
// instead of failing the first /magpie of a session.
const RETRY = /rpc\.(unavailable|method_not_found)|rpc is unavailable|unknown rpc|not (found|registered)/i
// The server plugin loads after the TUI; retry for up to 5 s before giving up.
const ATTEMPTS = 20
const DELAY_MS = 250

async function call<T>(run: () => Promise<T>): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (!RETRY.test(errorText(error))) throw error
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS))
    }
  }
  throw lastError
}

export function setup(ctx: V2TuiContext): void {
  ctx.keymap.layer(() => ({
    mode: "global",
    commands: [
      {
        id: `${TUI_ID}.magpie`,
        title: "Magpie runtime",
        description: "Magpie config [refresh|status|list|gateways]",
        group: "Magpie",
        palette: true,
        slash: { name: "magpie", arguments: true },
        run: async (input) => {
          try {
            const result = await call(() => client(ctx).run({ arg: input ?? "" }))
            ctx.ui.toast.show({
              title: "Magpie",
              message: result.message,
              variant: result.status === "ok" ? "success" : result.status === "report" ? "info" : "error",
            })
          } catch (error) {
            ctx.ui.toast.show({
              title: "Magpie",
              message: `Magpie command failed: ${errorText(error)}`,
              variant: "error",
            })
          }
        },
      },
    ],
  }))
}

export default { id: TUI_ID, setup } satisfies TuiPlugin.Definition
