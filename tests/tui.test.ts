import { afterEach, describe, expect, it, vi } from 'vitest';
import { TUI_ID } from '../src/ids.js';
import { rpcDefinition, type MagpieRpcResult } from '../src/rpc.js';
import { setup as setupTui, type V2TuiContext } from '../src/tui.js';

interface Command {
  id?: string;
  title?: string;
  slash?: { name: string; arguments?: true };
  run: (input?: string) => Promise<void>;
}

interface Toast {
  title?: string;
  message?: string;
  variant?: string;
}

function makeTui(options: {
  run?: (input: { arg: string }) => Promise<MagpieRpcResult>;
  toasts?: Toast[];
} = {}) {
  const toasts = options.toasts ?? [];
  const calls: Array<{ arg: string }> = [];
  const rpcSpy = vi.fn(() => ({
    run: async (input: { arg: string }) => {
      calls.push(input);
      if (options.run) return options.run(input);
      return { status: 'ok' as const, message: `Magpie: ${input.arg}` };
    },
  }));
  let layer: { mode?: string; commands?: Command[] } | undefined;
  const ctx = {
    keymap: {
      layer: (factory: () => { mode?: string; commands?: Command[] }) => {
        layer = factory();
      },
    },
    ui: { toast: { show: (toast: Toast) => toasts.push(toast) } },
    client: { rpc: rpcSpy },
  };
  setupTui(ctx as unknown as V2TuiContext);
  const command = layer?.commands?.[0];
  if (!command) throw new Error('command not registered');
  return { command, layer: layer!, toasts, calls, rpcSpy };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('tui', () => {
  it('registers a global keymap command and slash entry', () => {
    const { command, layer } = makeTui();
    expect(layer.mode).toBe('global');
    expect(command.id).toBe(`${TUI_ID}.magpie`);
    expect(TUI_ID).toBe('magpie.providers.tui');
    expect(command.slash).toEqual({ name: 'magpie', arguments: true });
  });

  it('calls rpc(rpcDefinition).run with { arg } and toasts success for ok', async () => {
    const { command, toasts, calls, rpcSpy } = makeTui();
    await command.run('list');
    expect(rpcSpy).toHaveBeenCalledWith(rpcDefinition);
    expect(calls[0]).toEqual({ arg: 'list' });
    expect(toasts[0]).toEqual({
      title: 'Magpie',
      message: 'Magpie: list',
      variant: 'success',
    });
  });

  it('defaults arg to empty string', async () => {
    const { command, calls } = makeTui();
    await command.run();
    expect(calls[0]).toEqual({ arg: '' });
  });

  it('toasts info for report and error for error status', async () => {
    const toasts: Toast[] = [];
    let result: MagpieRpcResult = { status: 'report', message: 'report body' };
    const { command } = makeTui({ toasts, run: async () => result });

    await command.run('status');
    expect(toasts[0]).toEqual({ title: 'Magpie', message: 'report body', variant: 'info' });

    result = { status: 'error', message: 'refresh failed' };
    await command.run('refresh');
    expect(toasts[1]).toEqual({ title: 'Magpie', message: 'refresh failed', variant: 'error' });
  });

  it('retries transient RPC-unavailable errors up to success', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const { command, toasts } = makeTui({
      run: async () => {
        attempts++;
        if (attempts <= 5) throw new Error('RPC is unavailable: magpie.providers');
        return { status: 'ok', message: 'done' };
      },
    });
    const pending = command.run('status');
    await vi.advanceTimersByTimeAsync(250 * 6);
    await pending;
    expect(attempts).toBe(6);
    expect(toasts[0]).toEqual({ title: 'Magpie', message: 'done', variant: 'success' });
  });

  it('gives up after 20 attempts of transient RPC-unavailable errors', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const { command, toasts } = makeTui({
      run: async () => {
        attempts++;
        throw new Error('rpc.method_not_found: magpie.providers.run');
      },
    });
    const pending = command.run('status');
    await vi.advanceTimersByTimeAsync(250 * 25);
    await pending;
    expect(attempts).toBe(20);
    expect(toasts[0].title).toBe('Magpie');
    expect(toasts[0].variant).toBe('error');
    expect(toasts[0].message).toBe(
      'Magpie command failed: rpc.method_not_found: magpie.providers.run',
    );
  });

  it('does not retry non-RPC errors', async () => {
    let attempts = 0;
    const { command, toasts } = makeTui({
      run: async () => {
        attempts++;
        throw new Error('denied');
      },
    });
    await command.run('status');
    expect(attempts).toBe(1);
    expect(toasts[0]).toEqual({
      title: 'Magpie',
      message: 'Magpie command failed: denied',
      variant: 'error',
    });
  });
});
