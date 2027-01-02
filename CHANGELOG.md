# Changelog

All notable changes to `opencode-magpie-plugin`. Releases without available notes are omitted.

## Unreleased

### Bug fixes

- Fixed `./tui` named `id` export: was exporting the server id `magpie.providers` instead of the TUI id `magpie.providers.tui`, causing id collision on hosts that read the named export.
- Fixed `fetchModels` rejecting the entire catalog when any model row lacks `owned_by`; models without `owned_by` are now accepted (field is optional in the Magpie API).
- Fixed `drawImage` URL fallback hanging indefinitely; now uses a 30-second timeout and throws a descriptive error on non-OK responses.
- Fixed temp file collisions in image and video generation; filenames now include a random suffix (`image-<ts>-<rand>.png`, `video-<ts>-<rand>.mp4`).
- Fixed crash in `collectModels` and `registerImageTools`/`registerVideoTools` when `connections` is empty.
- Extended `FAILED`/`DONE` job status sets for video generation to include `error`, `rejected`, `success`, `done`, `complete`, preventing unknown terminal statuses from polling until the 20-minute deadline.
- Fixed `reasoning_levels: []` blocking the fallback to `supported_reasoning_levels`; an empty `reasoning_levels` array now correctly defers to `supported_reasoning_levels`.
- Fixed `hasUnpricedModel` triggering perpetual 6-hour models.dev refetch for routing groups, which intentionally have no built-in or models.dev price; routing group models are now excluded from the unpriced check.
- Fixed double/triple reads of the models.dev cache file; `catalogSource` now parses the file once and threads the data through `readCatalogCache` and `loadCatalogCache`.
- Fixed `attempts` map never being cleared after a successful models.dev fetch, preventing timely future refreshes.
- Fixed clock-skew edge case where a future file `mtime` caused negative cache age, keeping the cache permanently non-stale.
- Fixed multi-gateway runtime refresh being all-or-nothing; a single gateway failure no longer discards successful updates from all other gateways.
- Fixed `/magpie refresh` allowing concurrent overlapping refreshes; a second call while a refresh is in progress now returns the current status immediately.
- Fixed `probeGateway` following redirects by default; it now uses `redirect: 'error'` to match `fetchModels` security posture.
- Improved O(n²) model deduplication in `buildInventory` to O(n) using a per-provider `Set`.
- Improved fast-variant row lookup in `buildInventory` from O(n²) to O(1) using a wire-id `Map`.

## Unreleased (previous)

- Added the `./tui` entry point (`magpie.providers.tui`) plus the instant `/magpie` command over plugin RPC (`magpie.providers.run`), with `status`, `list`, `gateways`, and `refresh` subcommands rendering in a toast without a model roundtrip.
- `/magpie refresh` reports added and removed model counts; unknown or empty arguments show the status report.
- Removed the legacy server `magpie` command; `/magpie` is provided by the `./tui` entry.
- Registered RPC before gateway discovery so early `/magpie` calls do not fail, and surfaced refresh failures in command output.
- Shortened the TUI command description to `Magpie config [refresh|status|list|gateways]`.
- Removed the legacy `./gui-experimental` CommonJS entry point and Yuri provider icon support. The `icon` and `lightIcon` fields are no longer accepted in `groups` configuration. OpenCode Desktop users will no longer see the legacy CommonJS bundle warning.

## 0.8.0

- Added video generation: `magpie.video_list` (lists video models and merges by original model ID across gateways) and `magpie.video_gen` (creates, polls, and downloads mp4 through Magpie's video API under the configured gateway base URL, returning a file path and Markdown link), plus the `magpie-video-generate` skill. Parameters: `prompt`, optional `model` (defaults to the video model in Magpie settings, or the last gateway's default in multi-gateway mode), `seconds`, `size`, `image`, and `reference_images`. 429/503 responses with `Retry-After` wait and retry, up to 20 minutes total; videos are saved under `magpie-videos/` in the system temp directory.
- Added the `./gui-experimental` entry point: registers icons with Yuri's `yuri.provider-icon` for `magpie-<id>` providers generated from `options.groups`. `groups` accepts optional `icon` and `lightIcon`; when omitted, the Magpie icon is used with automatic light/dark handling.

## 0.6.0

- Added `options.agentID` for `X-Magpie-Agent` request attribution without changing the real `User-Agent` or generating Agent-specific keys.

## 0.5.0

- Split local default routing groups into Magpie Group (`magpie-group`) and Magpie Auto (`magpie-auto`); models under the old `magpie-magpie` provider need to be selected again, and ordering configuration needs updated provider IDs.
- Remote nested routing groups appear as Group · Remote Magpie and Auto · Remote Magpie, provider names contain Magpie only once, and remote source name casing is normalized. Remote provider IDs, original request IDs, pricing, and Fast behavior are unchanged.

## 0.4.2

- Fixed provider display names for routing groups (`auto` / `group`) under remote gateways: they now show "Magpie" instead of "routing group".

## 0.4.1

- Image generation skill adds a fallback rule: when a model is unavailable (quota, credits, unsupported sizes, etc.), do not retry the same model; switch to another model from `image_list` (prefer another provider), trying up to three models.

## 0.4.0

- Added image generation: `magpie.image_list` (lists image models available from Magpie) and `magpie.image_gen` (generates images through Magpie `/v1/images/generations` and returns `![image](path)`), plus the `magpie-image-generate` skill. The agent loads the skill before generating.
- When `model` is omitted, the image model selected in Magpie settings is used; images are saved under `magpie-images/` in the system temp directory.

## 0.3.0

- Added `options.remote.baseURL` and `options.remote.token` for remote Magpie gateways and reverse proxies with path prefixes.
- The API base URL preserves the full path and does not append `/v1` automatically; discovery, refresh, and native inference protocols share the remote configuration and Gateway Key.
- Remote mode does not start local Magpie or read local plugin Fast capabilities; failed refreshes still keep the most recent successful catalog.

## 0.2.0

- Catalog presentation moved to plugin options: routing group bucketing, display names, and ordering are configured in `opencode.jsonc`, so upgrades no longer overwrite the user's layout. Defaults are empty and match the previous catalog. Gateways, the price table, and Fast pricing are unchanged.

## 0.1.9

- Unpriced models are no longer removed from the picker: they remain listed and selectable, just without `cost`. An empty cost is not $0 and does not mean actually free.
- When Magpie has no quote for `muse-*`, the plugin falls back to Meta official models.dev prices rather than reseller quotes. Muse Wonder 1.0 is `$4/$20/$0.20` input/output/cache-read, and Muse Spark 1.3 is `$1.25/$4.25/$0.15`. Units are USD per million tokens. These are Meta list prices, not Cursor billing rates.

## 0.1.8

- Fixed loss of context-tiered prices: preserve the built-in table, models.dev `tier.type=context`, and Magpie `above` tiers, letting OpenCode choose a whole-request rate based on each request's input (including cache).
- GPT-6 Astra standard pricing is `$10/$50/$1/$12.5` input/output/cache-read/cache-write, and `$20/$75/$2/$25` above 272K input; both Fast tiers are twice the standard price. Units are USD per million tokens.
- Added Standard/Fast long-context tiers for GPT-6 Sol, GPT-6 Luna, and GPT-6.1 Sol; GPT-6.1 Sol uses its own `$0.10` cache-read price instead of falling back to the old Sol `$0.20`. Based on the [OpenAI official pricing page](https://developers.openai.com/api/docs/pricing) (2026-10-18).
- Automatically derived Fast models prefer explicitly registered standalone Fast prices; provider overrides, unknown prices, and routing group policies are preserved.

## 0.1.7

- Automatically derive `-fast` models when the model declares Fast support, routing with the original model ID plus `service_tier: "priority"` and preserving reasoning levels.
- Compatible with local plugin Fast metadata that older gateways do not expose; existing models with the same name win, and catalog refreshes add and remove entries in sync.
- Built-in rates unchanged; derived Fast models use the base model's reference price, and standalone Fast rates are not yet integrated.

## 0.1.6

- Unpriced routing groups remain selectable and keep their original names; OpenCode's cost estimate for these requests is still 0, which does not mean actually free. Check Magpie or service billing for actual cost.
- On macOS, when the Magpie app is found, prefer starting the windowed gateway and resolve installer symlinks; fall back to `serve` only if the app exits abnormally, avoiding a headless process seizing the port during slow startup or handoff to an existing app.
- Built-in rates unchanged; per-request actual routed member billing is not yet integrated.

## 0.1.5

- Added the models.dev cache as a fallback for missing prices without changing built-in rates or provider overrides. Supplementary prices come from models.dev and may change after its catalog updates; use actual service billing as authoritative.
- Cursor uses the `cursor` override and WorkBuddy uses `codebuddy`; other recognized services follow the corresponding provider in the table. Routing groups use only Magpie-supplied prices and do not guess based on members. Explicitly recorded zero prices are still treated as valid prices.
