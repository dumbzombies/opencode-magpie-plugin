import { Plugin } from "@opencode/plugin/tui";
declare const TUI_ID = "magpie.providers.tui";
type MagpieRpcResult = {
  status: 'ok' | 'report' | 'error';
  message: string;
};
export type V2TuiContext = Plugin.Context;
export declare function setup(ctx: V2TuiContext): void;
declare const _default: {
  id: string;
  setup: typeof setup;
};
export { type MagpieRpcResult, _default as default, TUI_ID as id };