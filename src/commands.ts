import type { GatewayConnection } from './gateway.js';
import type { Inventory } from './catalog.js';
import type { CommandEditor, CommandInvocation, SessionPromptInput } from './opencode.js';
import type { MagpieRpcResult } from './rpc.js';

export type MagpieGatewayState = {
  readonly connection: GatewayConnection;
  readonly apiURL: URL;
};

export type MagpieRuntimeState = {
  readonly gateways: readonly MagpieGatewayState[];
  readonly getInventories: () => Inventory[];
  readonly getLastRefresh: () => number | null;
  readonly isRefreshing: () => boolean;
  readonly refreshNow: () => Promise<void>;
};

const formatTime = (ms: number | null): string =>
  ms === null ? 'never' : new Date(ms).toISOString();

const countModels = (inventory: Inventory): number => {
  let total = 0;
  for (const entry of inventory) total += entry.models.length;
  return total;
};

export const formatStatus = (state: MagpieRuntimeState): string => {
  const inventories = state.getInventories();
  let providers = 0;
  let models = 0;
  for (const inv of inventories) {
    providers += inv.length;
    models += countModels(inv);
  }
  const lines: string[] = ['Magpie plugin runtime status', ''];
  lines.push(`gateways: ${state.gateways.length}`);
  lines.push(`refreshing: ${state.isRefreshing() ? 'yes' : 'no'}`);
  lines.push(`last refresh: ${formatTime(state.getLastRefresh())}`);
  lines.push(`providers: ${providers}`);
  lines.push(`models: ${models}`);
  state.gateways.forEach((gw, i) => {
    const inv = inventories[i] ?? [];
    lines.push('');
    lines.push(`gateway #${i + 1} (${gw.connection.remote ? 'remote' : 'local'})`);
    lines.push(`  baseURL: ${gw.connection.baseURL}`);
    lines.push(`  agentID: ${gw.connection.agentID ?? 'opencode'}`);
    lines.push(`  providers: ${inv.length}, models: ${countModels(inv)}`);
  });
  return lines.join('\n');
};

export const formatList = (state: MagpieRuntimeState): string => {
  const inventories = state.getInventories();
  if (inventories.length === 0 || inventories.every((inv) => inv.length === 0)) {
    return ['Magpie discovered models', '', '(no models; check gateway or wait for refresh)'].join(
      '\n',
    );
  }
  const lines: string[] = ['Magpie discovered models'];
  state.gateways.forEach((gw, i) => {
    const inv = inventories[i] ?? [];
    if (inv.length === 0) {
      lines.push('');
      lines.push(`gateway #${i + 1} ${gw.connection.baseURL}: no models`);
      return;
    }
    lines.push('');
    lines.push(`gateway #${i + 1} ${gw.connection.baseURL}`);
    for (const { info, models } of inv) {
      lines.push(`  ${info.name} (${info.id})`);
      for (const model of models) {
        lines.push(`    - ${model.providerID}/${model.id}  ${model.name}`);
      }
    }
  });
  return lines.join('\n');
};

export const formatGateways = (state: MagpieRuntimeState): string => {
  if (state.gateways.length === 0) return ['Magpie gateways', '', '(none configured)'].join('\n');
  const lines: string[] = ['Magpie gateways'];
  state.gateways.forEach((gw, i) => {
    lines.push('');
    lines.push(`#${i + 1}`);
    lines.push(`  type: ${gw.connection.remote ? 'remote' : 'local'}`);
    lines.push(`  baseURL: ${gw.connection.baseURL}`);
    lines.push(`  agentID: ${gw.connection.agentID ?? 'opencode'}`);
  });
  return lines.join('\n');
};

const WRAP_PREFIX =
  'Display this Magpie plugin runtime report to the user verbatim (preserve the code block). Do not add analysis or suggestions. If the user added a question after the command, answer it after the block.';

const wrapReport = (report: string, userText: string): string => {
  const block = `\`\`\`\n${report}\n\`\`\``;
  return userText.trim()
    ? `${WRAP_PREFIX}\n\n${block}\n\n${userText}`
    : `${WRAP_PREFIX}\n\n${block}`;
};

export const runMagpieAction = async (
  state: MagpieRuntimeState,
  rawArg: string,
): Promise<MagpieRpcResult> => {
  const arg = rawArg.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (arg === 'list') return { status: 'report', message: formatList(state) };
  if (arg === 'gateways') return { status: 'report', message: formatGateways(state) };
  if (arg === 'refresh') {
    let report = formatStatus(state);
    try {
      await state.refreshNow();
      report = formatStatus(state);
      return { status: 'ok', message: report };
    } catch (error) {
      return {
        status: 'error',
        message: `${report}\n\nrefresh failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  // status or unknown → status
  return { status: 'report', message: formatStatus(state) };
};

export const registerMagpieCommands = (
  editor: CommandEditor,
  state: MagpieRuntimeState,
  prompt: (input: SessionPromptInput) => Promise<unknown>,
): void => {
  const submit = async (inv: CommandInvocation, report: string): Promise<void> => {
    await prompt({
      ...inv.prompt,
      sessionID: inv.sessionID,
      text: wrapReport(report, inv.prompt.text ?? ''),
      delivery: inv.delivery,
    });
  };

  editor.add({
    name: 'magpie',
    description:
      'Magpie plugin runtime: /magpie [status|list|refresh|gateways]. No arg or unknown → status.',
    execute: async (inv) => {
      const result = await runMagpieAction(state, inv.prompt.text ?? '');
      await submit(inv, result.message);
    },
  });
};
