# opencode-magpie-plugin

[![npm](https://img.shields.io/npm/v/opencode-magpie-plugin)](https://www.npmjs.com/package/opencode-magpie-plugin)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](https://nodejs.org/)

OpenCode V2 plugin that brings Magpie's models, routing groups, image generation, and video generation into OpenCode without maintaining a second model configuration.

If you already use Magpie to manage Cursor, WorkBuddy, or a remote gateway, this plugin keeps OpenCode's model list, capabilities, and reference prices in sync. Account login, routing, and request forwarding stay in Magpie.

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Provider names and model IDs](#provider-names-and-model-ids)
- [Catalog and request behavior](#catalog-and-request-behavior)
- [Runtime commands](#runtime-commands)
- [Image and video generation](#image-and-video-generation)
- [Pricing and cost tracking](#pricing-and-cost-tracking)
- [Package entry points](#package-entry-points)
- [Local development](#local-development)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Testing and release](#testing-and-release)
- [Changelog](#changelog)
- [Contributing](#contributing)
- [Support](#support)
- [Related projects and license](#related-projects-and-license)

## Features

- Discover models, providers, and routing groups from a local or remote Magpie gateway at startup and refresh the catalog every 30 seconds.
- Use OpenCode's native Chat, Responses, or Anthropic runtime according to Magpie's `native_endpoints` metadata.
- Preserve model capabilities, context limits, output limits, modalities, reasoning levels, and Fast variants.
- Expose image generation and video generation tools plus their agent skills.
- Reuse Magpie's account and service credentials; the plugin does not copy upstream tokens.
- Start a local Magpie gateway automatically when it is installed but not running.
- Provide a built-in price table with models.dev fallback and provider-specific overrides.
- Inspect runtime state instantly in the TUI with `/magpie`.

```text
OpenCode V2
  ├─ /models: Cursor, WorkBuddy, Magpie routing groups
  ├─ capabilities, context limits, reasoning levels, and prices
  └─ Chat / Responses / Anthropic requests
          ↓
    local or remote Magpie gateway
          ↓
    Cursor / WorkBuddy / other configured services
```

This is an integration plugin, not a replacement for Magpie. Inference requests still go through the configured Magpie gateway. If you are dealing with rejected Claude Code subscription-channel TUI requests, see the separate package `magpie-claude-opencode-adapter`; this package does not include that prompt rewrite.

## Requirements

1. **OpenCode V2** with support for `setup()`, `provider.transform`, and the native provider runtime. V1 is not supported. The host supplies the optional peer dependency `@opencode/plugin` `^2.3.2`. The `./tui` entry uses `@opencode/plugin/tui`; the experimental `./gui-experimental` entry targets Yuri's `@opencode/plugin/gui` runtime, which is not part of `@opencode/plugin@2.7.0`.
2. **Node.js 22 or newer** (`engines.node >= 22`).
3. **Magpie** installed from the [Magpie website](https://usemagpie.ai/) and logged in to the services you need, with the required models enabled. When using a remote gateway, Magpie does not need to be installed locally.
4. The gateway must be reachable from the OpenCode service process. The local default is `http://127.0.0.1:3425`; see [Configuration](#configuration) for remote gateways.

Plugin loading and Cursor / WorkBuddy catalog registration are verified on macOS. Local gateway startup and Windows/Linux behavior are implemented but not yet verified across all platforms.

## Installation

Install directly from GitHub:

```sh
opencode plugin add github:dumbzombies/opencode-magpie-plugin
```

Or install the published package from npm:

```sh
opencode plugin add opencode-magpie-plugin
```

To pin a specific published version, append `@<version>` to the package name, for example `opencode-magpie-plugin@0.8.0`.

`opencode plugin add` installs the package and writes it into the global OpenCode configuration. Global configuration is usually `~/.config/opencode/opencode.json` or `opencode.jsonc`; OpenCode V2 also checks project-local `.opencode/opencode.json` / `.opencode/opencode.jsonc` files and creates `~/.config/opencode/opencode.json` when no configuration exists yet.

To configure it manually instead, add the plugin to the global configuration file (for example `~/.config/opencode/opencode.json` or `opencode.jsonc`):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-magpie-plugin"]
}
```

OpenCode can install plugins from npm registry packages or Git package specifiers, so you do not need to install the package globally first. Do not load both the npm version and a local file version of this plugin at the same time.

Restart the OpenCode service after changing plugin configuration:

```sh
opencode service restart
```

Verify that `magpie.providers` appears in `/plugins`, then open `/models` and select models under the Cursor, WorkBuddy, or Magpie groups.

## Quick start

1. Install the plugin with the command above.
2. Restart the service: `opencode service restart`.
3. Open `/plugins` and confirm `magpie.providers` is loaded.
4. Open `/models` and pick a model from a Magpie group.
5. Check the live catalog from the TUI with `/magpie status` or `/magpie list`.

The `/magpie` slash command is provided by the `./tui` plugin entry. The server entry registers the matching RPC method, so the command renders immediately in a toast without calling a model.

## Configuration

Plugin configuration lives in the object form of a `plugins` entry. `options` is optional; an empty or missing options object uses the defaults. Options and catalog presentation are parsed once during plugin setup, and the 30-second refresh reuses that snapshot; restart the OpenCode service after editing options.

```jsonc
{
  "plugins": [
    {
      "package": "opencode-magpie-plugin",
      "options": {
        "groups": [],
        "order": {},
        "remote": {
          "baseURL": "https://magpie.example.com/v1",
          "token": "{env:MAGPIE_REMOTE_TOKEN}"
        },
        "agentID": "opencode"
      }
    }
  ]
}
```

The server entry accepts only these top-level option keys: `groups`, `order`, `remote`, and `agentID`. Unknown keys are rejected at startup with the path of the invalid field. To configure multiple gateways, use `gateways` as the only top-level key.

### `groups`

`groups` buckets routing-group models (`group/*` and `auto/*`) into separate OpenCode providers. It does not affect vendor models such as `cursor/*` or `workbuddy/*`.

```jsonc
{
  "options": {
    "groups": [
      { "prefix": "adams-", "id": "adams", "name": "Adams" },
      { "prefix": "combo-", "id": "combo", "name": "Combo" }
    ]
  }
}
```

Each group entry supports:

| Field | Required | Description |
| --- | --- | --- |
| `prefix` | yes | Non-empty prefix to match after `group/` or `auto-` |
| `id` | yes | Non-empty bucket ID; provider ID is `magpie-` plus `encodeURIComponent(id)` |
| `name` | yes | Non-empty provider display name |
| `icon` | no | Non-empty dark-theme icon string for the Yuri GUI entry |
| `lightIcon` | no | Non-empty light-theme icon string for the Yuri GUI entry |

Matching rules:

- The longest matching `prefix` wins.
- A bare prefix such as `group/adams-` is not bucketed; there must be a model name after the prefix.
- A matched picker model ID drops the prefix, for example `group/adams-deepseek-v4.1-flash` becomes `magpie-adams/deepseek-v4.1-flash`.
- The original gateway model ID is never changed.
- Unmatched groups remain in `magpie-group` or `magpie-auto`.
- `auto/<model>` rows are matched using the picker key `auto-<model>`; dots in model names are preserved.

If `groups` is omitted or empty, routing groups use the default `magpie-group` and `magpie-auto` providers.

### `order`

`order` controls model order inside each provider. Keys are final provider IDs and values are final picker model IDs (the IDs shown in the picker after any prefix removal or `auto-` transformation).

```jsonc
{
  "options": {
    "order": {
      "magpie-adams": ["deepseek-v4.1-flash"],
      "magpie-cursor": ["grok-4.7@500k"]
    }
  }
}
```

- Earlier entries come first; models not listed keep a neutral weight and fall back to alphabetical order.
- An entry for a provider or model that does not exist is ignored.
- Duplicate IDs in a list keep the first occurrence.
- Generated `-fast` clones inherit the parent model's weight and follow it. An `order` entry for a generated `-fast` ID has no effect; a `-fast` model listed directly by the gateway can be ordered normally.
- Ordering between providers is controlled by the host and is not configurable here.

### `remote`

Configure a remote Magpie gateway by setting `options.remote`:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-magpie-plugin",
      "options": {
        "remote": {
          "baseURL": "https://magpie.example.com/magpie/v1",
          "token": "{env:MAGPIE_REMOTE_TOKEN}"
        }
      }
    }
  ]
}
```

- `remote` accepts only `baseURL` and `token`; unknown keys are rejected.
- `baseURL` must be an `http://` or `https://` URL without usernames, passwords, query parameters, or fragments. Trailing slashes are stripped.
- `token` is the remote Magpie **Gateway Key**, not a management-page `?k=` login key and not an upstream service token. It must be non-empty printable ASCII without whitespace and can be a literal or an OpenCode `{env:VAR}` reference. The plugin does not expand `{env:VAR}` itself; OpenCode must expand it before the options reach the plugin, otherwise the literal text is treated as the token.
- `baseURL` must include the full API prefix. The plugin does not add `/v1` or rewrite paths:

| Configuration | Models request | Chat request |
| --- | --- | --- |
| `https://host/v1` | `https://host/v1/models` | `https://host/v1/chat/completions` |
| `https://host/magpie/v1/` | `https://host/magpie/v1/models` | `https://host/magpie/v1/chat/completions` |
| `https://host/custom-api` | `https://host/custom-api/models` | `https://host/custom-api/chat/completions` |

Responses and Anthropic requests use `responses` and `messages` under the same prefix. The address must point to the **Magpie API gateway** (default port 3425), not the web management UI (default port 3430).

Remote discovery and inference use the same address and token. Remote mode does not read local Magpie gateway settings or local plugin Fast capabilities, does not auto-start a local gateway, and does not fall back to local after a failure. It still reads the local models.dev price cache described under [Cache behavior](#cache-behavior). Catalog requests use a 15-second timeout and reject redirects; the reverse proxy should serve the configured address directly.

### `gateways`

To connect multiple gateways, add one plugin entry and put each gateway's options in the `gateways` array. `{}` means a local gateway.

```jsonc
{
  "plugins": [{
    "package": "opencode-magpie-plugin",
    "options": {
      "gateways": [
        {},
        {
          "agentID": "yuri",
          "remote": {
            "baseURL": "https://magpie.example.com/v1",
            "token": "{env:MAGPIE_REMOTE_TOKEN}"
          }
        }
      ]
    }
  }]
}
```

Rules:

- `gateways` must be the only top-level option key and must be a non-empty array of objects.
- Each gateway entry accepts `groups`, `order`, `remote`, and `agentID`.
- Models are merged by internal provider ID (`magpie-…`) and picker model ID. Distinct models are kept; on collision, the later gateway's definition wins.
- Inference uses the gateway that supplied the model.
- If one gateway fails initial discovery, the plugin logs a warning and retries it on later refreshes while the other gateways still load.
- Image and video model lists merge by original model ID. If a model ID exists in multiple gateways, the later gateway wins. Omitting `model` uses the last gateway's default model.

### `agentID`

`options.agentID` is an optional request label. The default is `opencode`; valid values match `^[a-z0-9][a-z0-9._-]{0,63}$`.

It is sent as `X-Magpie-Agent` on catalog requests, model refresh, inference, image requests, and video requests. It does not override OpenCode's real `User-Agent`, generate an Agent-specific key, or act as UI source detection.

If Yuri obtains a gateway URL and key from Magpie's native Agent connection, pass them through unchanged:

```jsonc
{
  "plugins": [{
    "package": "opencode-magpie-plugin",
    "options": {
      "agentID": "yuri",
      "remote": {
        "baseURL": "http://127.0.0.1:3425/v1",
        "token": "{env:MAGPIE_AGENT_GATEWAY_KEY}"
      }
    }
  }]
}
```

The environment value must be the key Magpie assigned to that Agent connection, not upstream credentials. The plugin preserves `remote.token` and does not generate or rewrite it from `agentID`. Without `remote`, local connections keep their default behavior and do not change keys based on `agentID`. The plugin does not scan Yuri state files or edit OpenCode configuration.

### Yuri group icons

The `./gui-experimental` entry is a thin Yuri GUI wrapper that reads the same plugin `options` and registers an icon for each `magpie-<id>` provider through `yuri.provider-icon`. It reads `groups` from each gateway entry when `gateways` is used, otherwise from the top-level `groups`. If the same `id` appears more than once, the first encoded provider ID wins. Providers not listed in `groups` are unaffected.

Each group can include optional `icon` (dark theme) and `lightIcon` (light theme) values. If only `icon` is set, both themes share it. If neither is set, Yuri uses the built-in magpie icon with automatic light/dark coloring. Values are complete `<svg xmlns=…>` strings or base64 data URIs for PNG, WebP, or JPEG. Yuri enforces its own limits, including a 16 KiB SVG limit and restrictions on scripts, external references, and inline `style`.

The server entry validates options and fails startup on invalid fields. `./gui-experimental` is a legacy CommonJS bundle; newer OpenCode Desktop versions may warn that legacy CommonJS bundles are no longer supported. OpenCode itself does not load this entry point.

### Local gateway

When `remote` is not configured, the gateway address is resolved in this order:

1. `MAGPIE_ADDR` in the OpenCode service process.
2. `port` in `$XDG_CONFIG_HOME/magpie/settings.json`.
3. `port` in `~/.config/magpie/settings.json` when no XDG config path is set.
4. Default port `3425`.

`MAGPIE_ADDR` uses Magpie's listen address format; a leading single `:` shorthand becomes `127.0.0.1:`, and a missing scheme defaults to `http://`. Only loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) are accepted, and any path component is ignored. Wildcard listeners written as `0.0.0.0` or `[::]` are converted to loopback; a bare `::` is not accepted. The `settings.json` `port` value must be an integer from 1024 to 65535. Example:

```sh
MAGPIE_ADDR=127.0.0.1:3426 opencode --standalone
```

In shared service mode, setting the variable in a terminal does not necessarily change an already running OpenCode service environment. When using the portable Magpie edition with a custom port, set `MAGPIE_ADDR` explicitly.

If the gateway is not running, the plugin searches PATH, `~/.local/bin`, Homebrew paths, `/Applications/Magpie.app`, and `~/Applications/Magpie.app` (or `magpie.exe` on Windows) and starts it. On macOS, when the executable is inside `Magpie.app`, the plugin prefers `magpie tray`, which also serves the gateway and keeps the routing page available. It falls back to headless `magpie serve` only if the app exits abnormally; an app that is still starting or exited normally produces a "Magpie app gateway is not ready" error instead of starting a competing `serve` process. The `magpie serve` timeout error is used only after `serve` itself fails. Concurrent startups for the same base URL are deduplicated. Uninstalling the plugin does not stop a shared gateway that was already started. If the configured port is occupied by a non-Magpie service, startup fails with an error instead of sending model requests to it.

## Provider names and model IDs

Model display names match Magpie, except spaces before context windows are removed (`Claude Opus 5.5 @ 1m` is shown as `Claude Opus 5.5 @1m`). The model ID sent to Magpie is unchanged. Picker model IDs may be transformed for routing groups, custom `groups` buckets, `-fast` variants, and nested remote providers as shown below.

Internal provider IDs use namespaces so they do not collide with another Cursor / WorkBuddy plugin:

| Display name in OpenCode | Internal provider ID | Example model reference | Model sent to Magpie |
| --- | --- | --- | --- |
| Cursor | `magpie-cursor` | `magpie-cursor/gpt-5.5` | `cursor/gpt-5.5` |
| WorkBuddy | `magpie-workbuddy` | `magpie-workbuddy/claude-opus-4-6` | `workbuddy/claude-opus-4-6` |
| Magpie Group | `magpie-group` | `magpie-group/auto` | `group/auto` |
| Magpie Auto | `magpie-auto` | `magpie-auto/auto-glm-5.2` | `auto/glm-5.2` |
| Group · Remote Magpie | `magpie-remote-magpie%2Fgroup` | `magpie-remote-magpie%2Fgroup/group/auto` | `remote-magpie/group/auto` |
| Auto · Remote Magpie | `magpie-remote-magpie%2Fauto` | `magpie-remote-magpie%2Fauto/auto/glm-5.2` | `remote-magpie/auto/glm-5.2` |

Example models only show the format; the actual list depends on the current Magpie account and configuration. A custom provider ID maps to `magpie-` plus `encodeURIComponent(id)`, so `/` becomes `%2F` as in the remote examples.

Nested remote sources are grouped by the inner service. For example, `remote-magpie/cursor/gpt-5.6-terra@272k` appears under **Cursor · Remote Magpie**. That row has provider ID `magpie-remote-magpie%2Fcursor`, picker model ID `cursor/gpt-5.6-terra@272k`, and the full original ID is sent to Magpie. Relays can have multiple layers: for `remote-magpie/vps-us/cursor/gpt-5.1`, the provider ID is `magpie-remote-magpie%2Fvps-us%2Fcursor`, the picker model ID is everything after the first `/` (`vps-us/cursor/gpt-5.1`), and the display name is **Cursor · VPS US · Remote Magpie**. Innermost hop naming prefers Magpie's leaf label when present; the examples assume no overriding leaf label.

A routing group such as `group/auto` routes across services and is not split by `owned_by` or by the first candidate service. Local `group/` and `auto/` belong to **Magpie Group** and **Magpie Auto**; nested remote `remote-magpie/group/` and `remote-magpie/auto/` appear as **Group · Remote Magpie** and **Auto · Remote Magpie**. Provider names for default routing groups contain Magpie only once. The original gateway ID is preserved for requests, and pricing uses only prices supplied by Magpie rather than guessing from members.

The local default routing group provider IDs were split from `magpie-magpie` into `magpie-group` and `magpie-auto`. Existing selections need to be reselected, and `order` keys must use the new provider IDs. The new `auto/<model>` format defaults to `magpie-auto` with picker ID `auto-<model>` and request ID `auto/<model>`. The older `group/` format continues to default to `magpie-group`.

## Catalog and request behavior

### Discovery

Local mode first checks the gateway root path for `name: "magpie"`, then requests `/v1/models`. Remote mode requests `models` under the configured API base URL directly without probing the site root. Catalog requests include:

- `Authorization: Bearer <token>`
- `X-Magpie-Prices: 1`
- `X-Magpie-Agent: <agentID or opencode>`

Catalog requests use a 15-second timeout and reject redirects.

Chat discovery ignores rows with any `kind` value and rows whose ID has no `/`. Within one provider, duplicate picker model IDs keep the first row. Image and video models use their own tools instead of the chat catalog.

When the gateway provides no context window or zero, the default context is 256,000 tokens. When maximum output is missing or zero, the default is 32,000 tokens. Missing or empty input/output modalities default to `text`.

### Reasoning levels

Reasoning levels come from `reasoning_levels` (strings), or from `supported_reasoning_levels` (strings or `{ effort }` objects) when `reasoning_levels` is absent. A model with `reasoning: false` gets no reasoning variants even if levels are listed. Empty, duplicate, and `default` levels are omitted. An empty `reasoning_levels` array takes precedence over `supported_reasoning_levels`. Only levels actually declared by the gateway are exposed, and they can be selected in OpenCode's model variant controls or referenced as `provider/model#high`.

Variant settings are emitted for OpenCode's runtime; the host encodes them for the selected protocol (for example reasoning effort for Chat/Responses, or Anthropic thinking/effort, with `none` disabling Anthropic thinking). Missing levels are not guessed from model names.

### Fast models

If the gateway reports `priority` in `service_tiers`, the plugin adds a `-fast` picker variant such as `composer-2.5-fast`, displayed as `Composer 2.5` / `Composer 2.5 Fast`. Selecting it keeps the original model ID sent to Magpie, preserves reasoning variants, and adds `service_tier: "priority"` to the request body. A model already listed by the gateway with a `-fast` ID is not extended again.

In local mode, the plugin also unions Fast capabilities from `plugin-providers.json` in the Magpie config directory (`fast: true` for Cursor or plugin `serviceTiers` containing `priority`). Remote mode uses only the remote catalog and does not read local plugin capabilities.

For non-routing-group models, Fast variants prefer explicitly registered Fast rates and context tiers from the built-in price table. Routing-group Fast variants use only Magpie pricing or unknown pricing. When no separate Fast rate exists, the base model's reference price is kept; it does not imply the actual Fast rate.

### Native endpoints

OpenCode's built-in runtime is selected from `native_endpoints`:

| Magpie metadata | OpenCode runtime |
| --- | --- |
| Includes `/v1/messages` | `anthropic-compatible` |
| Otherwise includes `/v1/responses` | `openai-compatible/responses` |
| Otherwise | `openai-compatible` (Chat Completions) |

Messages, tool calls, and tool results are encoded by OpenCode's native runtime and relayed by Magpie. For requests whose origin and path fall under the selected gateway's API base URL, the plugin adds `X-Magpie-Session` and ensures the gateway is running; single-gateway mode also adds `X-Magpie-Agent`, while multi-gateway mode uses per-model provider headers.

When switching to the `openai` provider, tool call IDs longer than 64 characters in history are stably mapped to 48 characters, and matching tool result IDs are replaced with the same mapping. This applies to HTTP, WebSocket, and compressed requests without modifying persisted history, tool arguments, or output. See [tool call ID compatibility verification](https://github.com/dumbzombies/opencode-magpie-plugin/blob/main/docs/call-id-compatibility.md).

### Refresh behavior

- The catalog refreshes every 30 seconds.
- A successful refresh replaces the complete catalog; a failed refresh retains the most recent successful catalog.
- With one gateway, an initial discovery failure raises an initialization error instead of inventing models.
- With multiple gateways, a gateway that fails initial discovery is logged and retried on later refreshes while the other gateways load.
- If the refreshed inventory is identical to the current inventory, no provider reload occurs and the last refresh timestamp is not updated.
- A refresh requested while another refresh is running returns without starting a second refresh.

## Runtime commands

The `./tui` entry registers the `/magpie` slash command and global palette command:

| Usage | Behavior |
| --- | --- |
| `/magpie` or `/magpie status` | Show gateway count, refreshing state, last refresh time, total providers/models, and per-gateway type, baseURL, agentID, provider count, and model count |
| `/magpie list` | List gateways, each provider as `display name (provider ID)`, and each model as `providerID/pickerModelID  display name` |
| `/magpie gateways` | Show each gateway's type (`local` or `remote`), baseURL, and agentID |
| `/magpie refresh` | Trigger an immediate catalog refresh and report the count of distinct gateway model IDs added or removed, provider count, model count, and last refresh time |

Command parsing uses the first whitespace-separated argument, case-insensitively. An empty argument, `status`, or any unknown subcommand shows the status report.

Refresh reports the number of distinct gateway model IDs added or removed across all gateways. Status totals sum per-gateway provider and model entries, so duplicate models across gateways count separately there. If a refresh fails, the error includes the full status report followed by `refresh failed: <reason>`. If the catalog is unchanged, no provider reload occurs and the last refresh timestamp stays at the previous successful change time. A refresh requested while another refresh is running returns immediately and reports the current state (with zero added/removed) without starting a second refresh.

The TUI plugin (`magpie.providers.tui`) registers command id `magpie.providers.tui.magpie`, title `Magpie runtime`, group `Magpie`, palette entry, and slash command `{ name: "magpie", arguments: true }`. The server must load the `./tui` entry and register RPC (`ctx.rpc`). The RPC definition id is `magpie.providers`, method `run`, with input `{ "arg": string }` and output `{ "status": "ok" | "report" | "error", "message": string }`; the TUI maps `ok` to a success toast, `report` to an info toast, and `error` to an error toast. While the server plugin is still starting, the TUI makes up to 20 attempts at 250 ms intervals (about 5 seconds) before showing `Magpie command failed: <reason>`. The `./tui` entry and `/magpie` command require a build that includes the TUI export.

## Image and video generation

The plugin registers a `magpie` namespace in OpenCode's code mode and registers skills when the host exposes tool and skill APIs:

| Capability | Tools | Skill | Save location |
| --- | --- | --- | --- |
| Image generation | `magpie.image_list`, `magpie.image_gen` | `magpie-image-generate` | Temp directory `magpie-images/` |
| Video generation | `magpie.video_list`, `magpie.video_gen` | `magpie-video-generate` | Temp directory `magpie-videos/` |

### Image generation

- `magpie.image_list` requests `GET {baseURL}/models` with `Authorization: Bearer <token>`, `X-Magpie-Agent: <agentID>`, and `X-Magpie-Drawers: 1`, then filters rows where `kind === "image"`.
- `magpie.image_gen` accepts `prompt` (required, non-empty), `model`, `size` (`16:9`, `9:16`, `1:1`, or `WIDTHxHEIGHT`), and `quality` (`low`, `medium`, `high`, or `auto`). Unknown keys are rejected.
- Generation posts to `POST {baseURL}/images/generations` with `{ ...input, n: 1, response_format: "b64_json" }` and a 10-minute timeout.
- The response prefers `b64_json`; if absent, the plugin downloads the returned image URL. The file extension is detected from magic bytes (png/jpg/webp/gif) with `.png` as fallback.
- Images do not retry on 429/503; errors surface the Magpie error message or an HTTP status message.
- On success, the tool returns `![image](path)` plus an optional `(model)` line. Paths with spaces or brackets are wrapped in angle brackets.
- Image lists drop `remote-magpie/<id>` rows when the same gateway's list also contains `<id>`. This filtering is per gateway and does not deduplicate across gateways. In multi-gateway mode, failed gateways are skipped unless all gateways fail; an explicit unknown `model` throws, and omitting `model` uses the last gateway's default image model.

### Video generation

Video uses Magpie's OpenAI-style API under the configured base URL:

- `GET {baseURL}/models?kind=video` lists video models.
- `POST {baseURL}/videos` creates a job.
- `GET {baseURL}/videos/{id}` polls a job.
- `GET {baseURL}/videos/{id}/content` downloads the mp4.

`magpie.video_gen` accepts `prompt` (required), `model`, `seconds` (string or integer; sent as a string), `size` (`16:9`, `9:16`, or `WIDTHxHEIGHT`), `image` (first-frame image), and `reference_images` (array of reference images). Unknown keys are rejected. Images can be http(s) URLs or base64 data URIs.

Video requests send `Authorization: Bearer <token>` and `X-Magpie-Agent: <agentID>`. Polling defaults to every 3 seconds. Terminal failure states are `failed`, `cancelled`, `canceled`, and `expired`; completion states are `completed` and `succeeded`.

For 429/503 responses, the plugin waits and retries when `Retry-After` is present, accepting either seconds or an HTTP date. Each wait is capped at 60 seconds, and each create, poll, and download request retries up to 8 times. Without `Retry-After`, Magpie's error message is surfaced, or a generic HTTP status message if none is available. The whole task has a 20-minute deadline; on timeout the message includes the task ID when the job had already been created. On success, the tool returns the file path, a `[video](path)` link, and an optional `(model)` line.

Video lists use the same multi-gateway merging, per-gateway remote-duplicate suppression, and last-gateway default behavior as image lists.

## Pricing and cost tracking

### Price resolution order

The complete price table is built into [`src/model-pricing.ts`](https://github.com/dumbzombies/opencode-magpie-plugin/blob/main/src/model-pricing.ts), including model aliases, channel suffixes, version fallbacks, and provider-specific overrides.

Ordinary models use this order:

1. The built-in price table, with provider-specific overrides for recognized providers.
2. When the built-in table has no entry, `magpie_price` returned by Magpie.
3. When still unpriced, the local models.dev cache: prefer an exact ID for the same provider or a matching `canonical_model_id`, then an exact ID or `canonical_model_id` for recognized vendors (OpenAI, Anthropic, DeepSeek, Google, xAI, Meta). The plugin does not guess across versions, use reseller quotes, or treat subscription-plan zero prices as free.
4. When no source has a price, the model remains listed and selectable without `cost`. An empty cost is not $0.

Routing groups use only Magpie quotes and never infer member prices from `auto-*` names. A routing group may switch members between requests, so its displayed price is not guaranteed to equal any single member's price.

### Cache behavior

The models.dev cache is stored at `$XDG_CACHE_HOME/opencode-magpie-plugin/models.json` (default `~/.cache/opencode-magpie-plugin/models.json`). On first use the plugin may read Magpie's and OpenCode's `models.json` files read-only; downloads write only to the plugin's own cache directory. Each model refresh checks the cache, refreshing in the background after 24 hours, or as early as 6 hours when prices are missing on a subsequent refresh. Downloads are deduplicated within the same process and retry after at least 6 hours following a failure. Initial downloads and updates do not block discovery; the next 30-second refresh picks up the new catalog. Offline mode keeps the old cache.

The download source is `https://models.dev/api.json`. Base and context-tier prices are passed through to OpenCode. The package has zero runtime dependencies.

### Cost formula

The conceptual formula for ordinary billing is:

```text
cost = (uncached input × input + (visible output + reasoning) × output
      + cache read × cache.read + cache write × cache.write) / 1,000,000
```

Cache portions must not be counted again as uncached input. Token fields are normalized by the host runtime; the plugin does not rewrite token counts to make costs match. When an inherited price record lacks a cache unit price, that term maps to 0.

### Accuracy boundaries

- The table mixes official reference prices, service-specific estimates, and version fallbacks. It is **not real-time billing data for every model**.
- Magpie custom user prices do not override entries already matched in the built-in table.
- Routing group members can change dynamically, so catalog prices may differ from the selected member's price.
- `usage.magpie_deferred` for Cursor and similar services is late usage that Magpie records later; OpenCode's native runtime does not retroactively change historical costs.
- Separate one-hour cache-write pricing from Magpie is not currently supported.

OpenCode cost estimates are suitable for observing token cost but **cannot be guaranteed to exactly match final Magpie or subscription service bills**.

### Pricing subpath

The package exposes `opencode-magpie-plugin/pricing`:

```js
import { getModelPricing, resolveModelPricingKey } from 'opencode-magpie-plugin/pricing';

console.log(resolveModelPricingKey('claude-opus-4-6'));
console.log(getModelPricing('claude-opus-4-6', 'cursor'));
```

`getModelPricing()` returns `undefined` for unknown models instead of filling in zero, and callers receive a copy rather than mutable access to the global table. The subpath also exports `getRequiredModelPricing()` and `getAllModelPricings()`.

## Package entry points

| Export | Target | Purpose |
| --- | --- | --- |
| `.` | `dist/index.mjs` + `dist/index.d.mts` | Server plugin (`setupPlugin`, default plugin definition) |
| `./server` | `dist/index.mjs` + `dist/index.d.mts` | Alias of `.` |
| `./tui` | `dist/tui.mjs` + `dist/tui.d.mts` | TUI plugin that registers `/magpie` |
| `./pricing` | `dist/model-pricing.mjs` + `dist/model-pricing.d.mts` | Pricing helpers and table access |
| `./gui-experimental` | `dist/gui-experimental.cjs` | Legacy CommonJS Yuri GUI wrapper for provider icons |

The build also emits an internal content-hashed shared chunk used by the server and TUI bundles. The published npm package contains `dist/`, `icon.svg`, `LICENSE`, `package.json`, and the README (included automatically by npm); `src/`, `tests/`, and `docs/` are not published.

## Local development

```sh
git clone https://github.com/dumbzombies/opencode-magpie-plugin.git
cd opencode-magpie-plugin
pnpm install
pnpm build
```

Useful scripts:

- `pnpm type-check` — run TypeScript checks.
- `pnpm build` — compile `dist/`.
- `pnpm test` — run Vitest (requires Vitest in the environment).
- `pnpm lint` — run Biome checks (requires Biome in the environment).
- `pnpm check` — type-check, lint, test, build, and syntax-check `dist/gui-experimental.cjs`.

To use a local build, point the `plugins` array at the absolute directory:

```jsonc
{
  "plugins": ["file:///absolute/path/opencode-magpie-plugin/dist"]
}
```

The repository root directory (`file:///absolute/path/opencode-magpie-plugin`) also resolves through `package.json` exports in current OpenCode V2 builds. The target must be a directory; a direct file path such as `dist/index.mjs` is rejected with `configured plugin path must be a directory`. `opencode plugin add` accepts npm or Git specifiers, so file mode requires manual configuration.

After modifying source, run `pnpm build`, then restart the OpenCode service:

```sh
opencode service restart
```

## Security

- Treat Magpie Gateway Keys as secrets. Prefer `{env:VAR}` references over literal tokens in checked-in configuration.
- Restrict permissions on global OpenCode configuration files that contain literal tokens.
- The plugin does not copy upstream service tokens; Magpie manages account and service credentials.
- Remote endpoints must use `http://` or `https://` and cannot include embedded credentials, query parameters, or fragments.
- `options.agentID` is an attribution label, not an authentication mechanism; it does not override the real `User-Agent` or generate credentials.
- The package has no runtime dependencies, reducing the supply-chain surface.

## Troubleshooting

### Why does the Magpie routing graph show `magpie` instead of OpenCode?

The routing graph reads caller connection information, not prompts. Magpie's source identification depends on the Agent-specific Gateway Key, `User-Agent`, and forwarding metadata; requests passing through another Magpie layer may be identified as `magpie`. Middleware `ctx.agent` and recorded original forwarding source can also differ.

`options.agentID` only sets `X-Magpie-Agent`. It does not modify the real `User-Agent`, generate an Agent-specific key, or unconditionally override direct caller identity. Check the connection and forwarding labels in use; do not edit prompts to rename the routing graph. See [`agentID`](#agentid).

### Other issues

| Symptom | Check |
| --- | --- |
| `/plugins` has no `magpie.providers` | Confirm the current service reads the global config; in file mode confirm the path is a directory and `dist/` is built; check OpenCode logs |
| `/magpie` is missing | Confirm the `./tui` plugin entry is loaded and the server plugin registered RPC; restart the service |
| Startup reports `未安装 Magpie` (Magpie is not installed) | Install [Magpie](https://usemagpie.ai/) and confirm the OpenCode service PATH can find it |
| Startup timeout | Run `magpie serve` manually to inspect errors and check the listening port |
| Plugin loaded but no models | Log in to Magpie, enable services, and check `/v1/models`; missing prices no longer hide models |
| Added models do not appear | Wait for the next 30-second refresh; if initial discovery failed, restart OpenCode |
| Changed options but grouping did not change | Restart the OpenCode service; reload does not necessarily re-run `setup` |
| Profile reports `Model unavailable` | Check that the ID matches `groups` after prefix removal and that the group still exists in Magpie |
| Original Cursor and new Cursor both appear | Both plugins can coexist; Magpie's internal ID is `magpie-cursor` |
| Cost differs from actual billing | Review the pricing order, late usage, and tiered pricing boundaries above |
| Legacy CommonJS warning | The `./gui-experimental` entry is a legacy CommonJS bundle used by Yuri; newer OpenCode Desktop versions may warn about it |

Local catalog check (does not call a model):

```sh
curl http://127.0.0.1:3425/
curl -H 'Authorization: Bearer magpie' -H 'X-Magpie-Prices: 1' \
  http://127.0.0.1:3425/v1/models
```

The default port is 3425; use the port from Magpie settings if it was changed. Here `magpie` is the local gateway placeholder key, not an upstream account token.

## Testing and release

Tests cover catalog grouping and replacement, configuration presentation and validation, wire model IDs, protocol metadata, price normalization and overrides, unknown prices, reasoning levels, session headers, gateway identity checks, auto-start and concurrency deduplication, not-installed hints, image/video tools, TUI/RPC behavior, refresh failures, and cleanup. Tests do not consume real service quota.

Publishing is gated by `prepublishOnly: pnpm check`. Only the package contents described in [Package entry points](#package-entry-points) are published, and there are no runtime dependencies. When changing the price table, update the corresponding tests and describe the price sources and changes in release notes.

## Changelog

See [CHANGELOG.md](https://github.com/dumbzombies/opencode-magpie-plugin/blob/main/CHANGELOG.md) for version history.

## Contributing

1. Open an issue or fork the repository at [dumbzombies/opencode-magpie-plugin](https://github.com/dumbzombies/opencode-magpie-plugin).
2. Create a focused branch for the change.
3. Follow the development and verification steps in [Local development](#local-development).
4. Open a pull request describing the behavior change and the checks run.

Never include Gateway Keys, tokens, or other credentials in issues, logs, or pull requests.

## Support

Report bugs and feature requests at [GitHub Issues](https://github.com/dumbzombies/opencode-magpie-plugin/issues). Include the plugin version, OpenCode version, Node.js version, operating system, and redacted logs or configuration.

## Related projects and license

The plugin icon reuses [Magpie's small magpie SVG](https://usemagpie.ai/img/magpie-small.svg). The source file is [`icon.svg`](icon.svg), and `package.json` embeds the same graphic without relying on remote images.

- [Magpie](https://usemagpie.ai/): accounts, gateway, routing, and upstream relay.
- [OpenCode V2 plugins](https://opencode.ai/v2/docs/build/plugins): plugin lifecycle and dynamic provider API.

This is an independent integration project, not an official Magpie or OpenCode plugin. Plugin code is licensed under [MIT](LICENSE); Magpie and upstream services follow their own licenses and terms of service.
