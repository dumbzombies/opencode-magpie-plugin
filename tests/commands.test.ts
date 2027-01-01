import { describe, expect, it, vi } from 'vitest';
import type { Inventory, MagpieModel } from '../src/catalog.js';
import type { GatewayConnection } from '../src/gateway.js';
import {
  formatGateways,
  formatList,
  formatRefresh,
  formatStatus,
  runMagpieAction,
  type MagpieRuntimeState,
} from '../src/commands.js';

const buildInventory = (rows: MagpieModel[]): Inventory => {
  const map = new Map<string, Inventory[number]>();
  for (const row of rows) {
    const entry = map.get(row.owned_by) ?? {
      info: { id: `magpie-${row.owned_by}`, name: row.owned_by.charAt(0).toUpperCase() + row.owned_by.slice(1), activation: 'enabled' as const, package: '' },
      models: [],
    };
    entry.models.push({
      id: row.id.slice(row.id.indexOf('/') + 1),
      modelID: row.id,
      providerID: `magpie-${row.owned_by}`,
      name: row.display_name ?? row.id,
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      limit: { context: 200_000, output: 16_000 },
      variants: [],
      status: 'active' as const,
      enabled: true,
      time: { released: 0 },
      cost: [],
    });
    map.set(row.owned_by, entry);
  }
  return Array.from(map.values());
};

const localConnection: GatewayConnection = {
  baseURL: 'http://127.0.0.1:3425/v1',
  token: 'magpie',
  remote: false,
  ensure: async () => {},
};

const remoteConnection: GatewayConnection = {
  baseURL: 'https://magpie.example.com/v1',
  token: 'fixture-key',
  remote: true,
  agentID: 'yuri',
  ensure: async () => {},
};

const inventory: Inventory = buildInventory([
  { id: 'cursor/gpt-5.5', owned_by: 'cursor', display_name: 'GPT-5.5' },
  { id: 'workbuddy/claude-opus-4-6', owned_by: 'workbuddy', display_name: 'Claude Opus 4.6' },
]);

const state = (overrides: Partial<MagpieRuntimeState> = {}): MagpieRuntimeState => ({
  gateways: [
    { connection: localConnection, apiURL: new URL('http://127.0.0.1:3425/v1') },
    { connection: remoteConnection, apiURL: new URL('https://magpie.example.com/v1') },
  ],
  getInventories: () => [inventory, []],
  getLastRefresh: () => 1_700_000_000_000,
  isRefreshing: () => false,
  refreshNow: async () => {},
  ...overrides,
});

describe('formatStatus', () => {
  it('sums providers and models across gateways and reports refresh state', () => {
    const report = formatStatus(state());
    expect(report).toContain('gateways: 2');
    expect(report).toContain('providers: 2');
    expect(report).toContain('models: 2');
    expect(report).toContain('refreshing: no');
    expect(report).toContain('gateway #1 (local)');
    expect(report).toContain('gateway #2 (remote)');
    expect(report).toContain('http://127.0.0.1:3425/v1');
    expect(report).toContain('https://magpie.example.com/v1');
    expect(report).toContain('agentID: yuri');
  });

  it('shows never when lastRefresh is null', () => {
    expect(formatStatus(state({ getLastRefresh: () => null }))).toContain('last refresh: never');
  });

  it('shows yes when refreshing', () => {
    expect(formatStatus(state({ isRefreshing: () => true }))).toContain('refreshing: yes');
  });

  it('counts per-gateway models separately', () => {
    const report = formatStatus(
      state({ getInventories: () => [inventory, buildInventory([{ id: 'astra/gpt-6', owned_by: 'astra' }])] }),
    );
    expect(report).toContain('providers: 3');
    expect(report).toContain('models: 3');
  });
});

describe('formatList', () => {
  it('lists providers and models per gateway with selector IDs', () => {
    const report = formatList(state());
    expect(report).toContain('magpie-cursor/gpt-5.5  GPT-5.5');
    expect(report).toContain('magpie-workbuddy/claude-opus-4-6  Claude Opus 4.6');
    expect(report).toContain('Cursor (magpie-cursor)');
    expect(report).toContain('gateway #2 https://magpie.example.com/v1: no models');
  });

  it('shows placeholder when no models are discovered', () => {
    const report = formatList(state({ getInventories: () => [[], []] }));
    expect(report).toContain('no models');
  });
});

describe('formatGateways', () => {
  it('reports type, baseURL and agentID per gateway', () => {
    const report = formatGateways(state());
    expect(report).toContain('type: local');
    expect(report).toContain('type: remote');
    expect(report).toContain('agentID: yuri');
    expect(report).toContain('baseURL: http://127.0.0.1:3425/v1');
  });

  it('shows placeholder when no gateways configured', () => {
    expect(formatGateways(state({ gateways: [] }))).toContain('(none configured)');
  });
});

describe('runMagpieAction', () => {
  it('status returns a report', async () => {
    const result = await runMagpieAction(state(), 'status');
    expect(result).toEqual({ status: 'report', message: formatStatus(state()) });
  });

  it('list returns a report', async () => {
    const result = await runMagpieAction(state(), 'list');
    expect(result).toEqual({ status: 'report', message: formatList(state()) });
  });

  it('gateways returns a report', async () => {
    const result = await runMagpieAction(state(), 'gateways');
    expect(result).toEqual({ status: 'report', message: formatGateways(state()) });
  });

  it('unknown and default fall back to status report', async () => {
    const expected = formatStatus(state());
    expect(await runMagpieAction(state(), 'bogus')).toEqual({ status: 'report', message: expected });
    expect(await runMagpieAction(state(), '')).toEqual({ status: 'report', message: expected });
  });

  it('refresh success returns ok with added/removed model counts', async () => {
    const next = buildInventory([
      { id: 'cursor/gpt-5.5', owned_by: 'cursor', display_name: 'GPT-5.5' },
      { id: 'cursor/gpt-6', owned_by: 'cursor', display_name: 'GPT-6' },
    ]);
    let current: Inventory[] = [inventory, []];
    const s = state({
      getInventories: () => current,
      refreshNow: vi.fn(async () => {
        current = [next, []];
      }),
    });
    const result = await runMagpieAction(s, 'refresh');
    expect(result.status).toBe('ok');
    expect(result.message).toContain('Magpie catalog refreshed');
    expect(result.message).toContain('models: 2');
    expect(result.message).toContain('added: 1');
    expect(result.message).toContain('removed: 1');
  });

  it('formatRefresh reports unchanged catalog', () => {
    const ids = new Set(['magpie-cursor/gpt-5.5']);
    expect(formatRefresh(ids, ids, [inventory], 1_700_000_000_000)).toBe(
      [
        'Magpie catalog refreshed',
        '',
        'last refresh: 2023-11-14T22:13:20.000Z',
        'providers: 2',
        'models: 1',
        'added: 0',
        'removed: 0',
      ].join('\n'),
    );
  });

  it('refresh failure returns error with the initial report and failure reason', async () => {
    const s = state({
      refreshNow: async () => {
        throw new Error('boom');
      },
    });
    const result = await runMagpieAction(s, 'refresh');
    expect(result.status).toBe('error');
    expect(result.message).toBe(`${formatStatus(s)}\n\nrefresh failed: boom`);
  });
});
