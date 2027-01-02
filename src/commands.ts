import type { GatewayConnection } from './gateway.js';
import type { Inventory } from './catalog.js';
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

const modelIDSet = (inventories: readonly Inventory[]): Set<string> => {
  const ids = new Set<string>();
  for (const inv of inventories) {
    for (const { models } of inv) {
      for (const model of models) ids.add(model.modelID);
    }
  }
  return ids;
};

const countProviders = (inventories: readonly Inventory[]): number => {
  let total = 0;
  for (const inv of inventories) total += inv.length;
  return total;
};

export const formatRefresh = (
  before: Set<string>,
  after: Set<string>,
  inventories: readonly Inventory[],
  ms: number | null,
): string => {
  let added = 0;
  for (const id of after) if (!before.has(id)) added++;
  let removed = 0;
  for (const id of before) if (!after.has(id)) removed++;
  return [
    'Magpie catalog refreshed',
    '',
    `last refresh: ${formatTime(ms)}`,
    `providers: ${countProviders(inventories)}`,
    `models: ${after.size}`,
    `added: ${added}`,
    `removed: ${removed}`,
  ].join('\n');
};

export const runMagpieAction = async (
  state: MagpieRuntimeState,
  rawArg: string,
): Promise<MagpieRpcResult> => {
  const arg = rawArg.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (arg === 'list') return { status: 'report', message: formatList(state) };
  if (arg === 'gateways') return { status: 'report', message: formatGateways(state) };
  if (arg === 'refresh') {
    if (state.isRefreshing()) {
      return { status: 'report', message: `${formatStatus(state)}\n\nalready refreshing` };
    }
    const before = modelIDSet(state.getInventories());
    try {
      await state.refreshNow();
      const after = modelIDSet(state.getInventories());
      return {
        status: 'ok',
        message: formatRefresh(before, after, state.getInventories(), state.getLastRefresh()),
      };
    } catch (error) {
      return {
        status: 'error',
        message: `${formatStatus(state)}\n\nrefresh failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  // status or unknown → status
  return { status: 'report', message: formatStatus(state) };
};
