import { TUI_ID, id, rpcDefinition } from "./rpc-51ff92ba.mjs";
// src/tui.ts
function errorText(error) {
	if (error instanceof Error) return error.message;
	if (typeof error === "string") return error;
	if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
	return "unknown error";
}
function client(ctx) {
	return ctx.client.rpc(rpcDefinition);
}
const RETRY = /rpc\.(unavailable|method_not_found)|rpc is unavailable|unknown rpc|not (found|registered)/i;
const ATTEMPTS = 20;
const DELAY_MS = 250;
async function call(run) {
	let lastError;
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) try {
		return await run();
	} catch (error) {
		if (!RETRY.test(errorText(error))) throw error;
		lastError = error;
		await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
	}
	throw lastError;
}
function setup(ctx) {
	ctx.keymap.layer(() => ({
		mode: "global",
		commands: [{
			id: `${TUI_ID}.magpie`,
			title: "Magpie runtime",
			description: "Inspect the Magpie plugin instantly: /magpie [status|list|refresh|gateways]",
			group: "Magpie",
			palette: true,
			slash: {
				name: "magpie",
				arguments: true
			},
			run: async (input) => {
				try {
					const result = await call(() => client(ctx).run({ arg: input ?? "" }));
					ctx.ui.toast.show({
						title: "Magpie",
						message: result.message,
						variant: result.status === "ok" ? "success" : result.status === "report" ? "info" : "error"
					});
				} catch (error) {
					ctx.ui.toast.show({
						title: "Magpie",
						message: `Magpie command failed: ${errorText(error)}`,
						variant: "error"
					});
				}
			}
		}]
	}));
}
var tui_default = {
	id: TUI_ID,
	setup
};
export { tui_default as default, id, setup };
