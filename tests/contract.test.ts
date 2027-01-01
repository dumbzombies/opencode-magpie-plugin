import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { id, SERVER_ID, TUI_ID } from '../src/ids.js';
import serverEntry from '../src/index.js';
import { rpcDefinition, type MagpieRpcResult } from '../src/rpc.js';
import tuiEntry from '../src/tui.js';

// Static contract for the instant TUI/RPC port: manifest shape and the ids
// that wire the server plugin, RPC definition, and TUI plugin together.
const root = join(import.meta.dirname, '..');

interface Manifest {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  exports?: Record<string, unknown>;
  repository?: { type?: string; url?: string };
}

const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Manifest;

describe('plugin contract', () => {
  it('ships no runtime dependencies', () => {
    expect(manifest.dependencies ?? {}).toEqual({});
  });

  it('exports the TUI plugin entry with bundled types', () => {
    expect(manifest.exports?.['./tui']).toMatchObject({
      types: './dist/tui.d.mts',
      import: './dist/tui.mjs',
      default: './dist/tui.mjs',
    });
  });

  it('declares @opencode/plugin as an optional peer dependency', () => {
    expect(manifest.peerDependencies?.['@opencode/plugin']).toBeDefined();
    expect(manifest.peerDependenciesMeta?.['@opencode/plugin']).toEqual({ optional: true });
  });

  it('points repository at the magpie plugin repo', () => {
    expect(manifest.repository?.url).toContain(
      'github.com/dumbzombies/opencode-magpie-plugin',
    );
  });

  it('defines ids shared between server, rpc and tui', () => {
    expect(id).toBe('magpie.providers');
    expect(SERVER_ID).toBe('magpie.providers');
    expect(TUI_ID).toBe('magpie.providers.tui');
  });

  it('defines the rpc definition with a run method', () => {
    expect(rpcDefinition.id).toBe('magpie.providers');
    expect(rpcDefinition.methods.run).toBeDefined();
    expect(rpcDefinition.events).toEqual({});
    expectTypeOf<MagpieRpcResult>().toEqualTypeOf<{
      status: 'ok' | 'report' | 'error';
      message: string;
    }>();
  });

  it('defines the TUI plugin with its own id and setup', () => {
    expect(tuiEntry.id).toBe('magpie.providers.tui');
    expect(typeof tuiEntry.setup).toBe('function');
  });

  it('defines the server plugin with the shared id and setup', () => {
    expect(serverEntry.id).toBe('magpie.providers');
    expect(typeof serverEntry.setup).toBe('function');
  });
});
