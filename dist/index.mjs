import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { getModelPricing, resolveModelPricingKey } from "./model-pricing.mjs";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { SERVER_ID, rpcDefinition } from "./rpc-51ff92ba.mjs";
// src/call-ids.ts
/** Normalize the outgoing semantic transcript before encoding, compression, or WS delta selection. */
const normalizeOpenAICallIDs = ({ messages }) => {
	for (const message of messages) for (const part of message.content) {
		if (part.type !== "tool-call" && part.type !== "tool-result") continue;
		if (typeof part.id !== "string" || part.id.length <= 64) continue;
		part.id = `call_${createHash("sha256").update(part.id).digest("base64url")}`;
	}
};
// src/opencode.ts
const createTrackedSetup = () => {
	const registrations = [];
	return {
		track: async (registration) => {
			registrations.push(await registration);
		},
		cleanup: async () => {
			await registrations.splice(0).reverse().reduce(async (previous, registration) => {
				await previous;
				await registration.dispose().catch(() => {});
			}, Promise.resolve());
		}
	};
};
const reloadProviderCatalog = async (ctx) => {
	await ctx.provider?.reload();
};
/** USD per million tokens. Missing cache rates retain the original registry's zero fallback. */
const normalizeModelCosts = (cost) => {
	if (!cost || typeof cost !== "object") return [];
	const value = cost;
	if (typeof value.input !== "number" || !Number.isFinite(value.input) || typeof value.output !== "number" || !Number.isFinite(value.output)) return [];
	const base = {
		input: value.input,
		output: value.output,
		cache: {
			read: value.cache?.read ?? value.cache_read ?? 0,
			write: value.cache?.write ?? value.cache_write ?? 0
		}
	};
	const valid = (rate) => typeof rate === "number" && Number.isFinite(rate) && rate >= 0;
	if (![
		base.input,
		base.output,
		base.cache.read,
		base.cache.write
	].every(valid)) return [];
	const result = [base];
	for (const raw of Array.isArray(value.tiers) ? value.tiers : []) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw;
		const size = entry.tier ? entry.tier.type === "context" ? entry.tier.size : void 0 : entry.above;
		if (!valid(size) || !Number.isInteger(size)) continue;
		const rates = {
			input: entry.input ?? base.input,
			output: entry.output ?? base.output,
			cache: {
				read: entry.cache?.read ?? entry.cache_read ?? base.cache.read,
				write: entry.cache?.write ?? entry.cache_write ?? base.cache.write
			}
		};
		if (![
			rates.input,
			rates.output,
			rates.cache.read,
			rates.cache.write
		].every(valid)) continue;
		result.push({
			...rates,
			tier: {
				type: "context",
				size
			}
		});
	}
	return result;
};
const toClassicModelInfo = (providerID, catalogID, entry) => ({
	id: catalogID,
	modelID: entry.id,
	providerID,
	name: entry.name,
	capabilities: {
		tools: entry.tool_call !== false,
		input: entry.modalities?.input?.length ? entry.modalities.input : ["text"],
		output: entry.modalities?.output?.length ? entry.modalities.output : ["text"]
	},
	limit: { ...entry.limit },
	variants: [],
	status: "active",
	enabled: true,
	time: { released: 0 },
	cost: normalizeModelCosts(entry.cost)
});
// src/catalog-cache.ts
/**
* models.dev catalog, read the way Magpie reads it.
*
* Magpie fetches `models.dev/api.json`, keeps it in `~/.cache/magpie/models.json`,
* uses OpenCode's `~/.cache/opencode/models.json` when its own is absent, treats it
* as stale after a day, and looks again sooner when a model it cannot price appears.
* This module mirrors that, so a model Magpie knows comes with a price here too.
*/
const MODELS_DEV_URL = "https://models.dev/api.json";
const DAY = 864e5;
const MISSING_RETRY = 216e5;
/** Own writable cache, followed by read-only Magpie and OpenCode seed catalogs. */
const cachePaths = () => {
	const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
	return [
		join(cache, "opencode-magpie-plugin", "models.json"),
		join(cache, "magpie", "models.json"),
		join(cache, "opencode", "models.json")
	];
};
const parse = (text) => {
	try {
		const raw = JSON.parse(text);
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
		const data = raw;
		const result = {};
		for (const [key, value] of Object.entries(data)) {
			if (!value || typeof value !== "object" || Array.isArray(value)) continue;
			const provider = value;
			if (!provider.models || typeof provider.models !== "object" || Array.isArray(provider.models)) continue;
			const models = provider.models;
			const validModels = {};
			for (const [mid, mval] of Object.entries(models)) if (mval && typeof mval === "object" && !Array.isArray(mval)) validModels[mid] = mval;
			result[key] = {
				...provider,
				models: validModels
			};
		}
		return Object.keys(result).length > 0 ? result : void 0;
	} catch {
		return;
	}
};
/** First readable, valid catalog and its age; a corrupt file does not hide the seeds. */
const catalogSource = async () => {
	for (const path of cachePaths()) {
		let age;
		let data;
		try {
			const stats = await stat(path);
			if (!stats.isFile()) continue;
			data = parse(await readFile(path, "utf8"));
			if (!data) continue;
			age = Math.max(0, Date.now() - stats.mtimeMs);
		} catch {
			continue;
		}
		return {
			path,
			age,
			data
		};
	}
};
const readCatalogCache = async () => {
	const [first] = cachePaths();
	const source = await catalogSource();
	if (!source) return {
		data: void 0,
		path: first,
		stale: true
	};
	return {
		data: source.data,
		path: source.path,
		stale: source.age > DAY,
		age: source.age
	};
};
/** Download the catalog and write it atomically, leaving the previous file intact on failure. */
const fetchCatalogCache = async (url = MODELS_DEV_URL, timeout = 3e4) => {
	const path = cachePaths()[0];
	const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
	if (!response.ok) throw new Error(`models.dev 返回 HTTP ${response.status}`);
	const text = await response.text();
	const data = parse(text);
	if (!data || Object.keys(data).length === 0) throw new Error("models.dev 返回了无效的模型目录");
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${randomUUID()}.tmp`;
	try {
		await writeFile(temporary, text);
		await rename(temporary, path);
	} finally {
		await rm(temporary, { force: true });
	}
	return {
		data,
		path,
		stale: false
	};
};
/** Read the cache and refresh it in the background when stale; discovery never waits on the network. */
const attempts = /* @__PURE__ */ new Map();
const pending = /* @__PURE__ */ new Map();
const loadCatalogCache = async (missing = false) => {
	const cache = await readCatalogCache().catch(() => ({
		data: void 0,
		path: cachePaths()[0],
		stale: true
	}));
	const path = cachePaths()[0];
	if ((cache.stale || missing && missingPriceStale(cache)) && !pending.has(path) && Date.now() - (attempts.get(path) ?? -1e400) >= MISSING_RETRY) {
		attempts.set(path, Date.now());
		const task = fetchCatalogCache().then(() => {
			attempts.delete(path);
		}).catch((error) => {
			console.warn("[magpie] models.dev 价格目录刷新失败，继续使用本地缓存：", error instanceof Error ? error.message : String(error));
		}).finally(() => {
			pending.delete(path);
		});
		pending.set(path, task);
	}
	return cache;
};
/** A model Magpie gave no price for: refetch sooner than a day, as Magpie does. */
const missingPriceStale = (cache) => (cache.age ?? 1e400) > MISSING_RETRY;
const bareID = (id) => {
	const slash = id.indexOf("/");
	return slash < 0 ? id : id.slice(slash + 1);
};
const catalogPrice = (cost) => {
	if (!cost || typeof cost.input !== "number" || typeof cost.output !== "number") return void 0;
	if ([
		cost.input,
		cost.output,
		cost.cache_read ?? 0,
		cost.cache_write ?? 0
	].some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0)) return void 0;
	const [base, ...tiers] = normalizeModelCosts(cost);
	return {
		...base,
		...tiers.length ? { tiers } : {}
	};
};
/**
* The price models.dev lists for a model, under the maker that sells it.
*
* The maker's own catalog is the only one read, so a reseller's tariff never
* passes for the maker's. Matching follows models.dev's own links rather than
* guessing by name:
* 1. the maker's entry of that id;
* 2. the maker's entry whose `canonical_model_id` is it, e.g. DeepSeek's
*    `deepseek-flash` standing for `deepseek/deepseek-v4.1-flash`;
* Known model prefixes may fall back to the maker's catalog. Conflicting
* canonical entries and subscription-plan catalogs are not used for prices.
*/
const lookupCatalogPrice = (catalog, maker, modelID) => {
	if (/(?:^|-)plan(?:-|$)/i.test(maker)) return void 0;
	const id = modelID.replace(/@\d+(?:k|m)$/i, "").replace(/-fast$/i, "").toLowerCase();
	const own = priceInProvider(catalog, maker, id);
	if (own) return own;
	const vendor = /^(?:gpt-|o[134](?:-|$))/.test(id) ? "openai" : id.startsWith("claude-") ? "anthropic" : id.startsWith("deepseek-") ? "deepseek" : id.startsWith("gemini-") ? "google" : id.startsWith("grok-") ? "xai" : id.startsWith("muse-") ? "meta" : void 0;
	return vendor && vendor !== maker ? priceInProvider(catalog, vendor, id) : void 0;
};
const priceInProvider = (catalog, maker, id) => {
	const models = catalog?.[maker.toLowerCase()]?.models;
	if (!models) return void 0;
	const bare = bareID(id).toLowerCase();
	const canonical = `${maker.toLowerCase()}/${bare}`;
	const entries = Object.entries(models).map(([key, model]) => ({
		...model,
		id: model.id ?? key
	}));
	const exact = entries.find((model) => model.id.toLowerCase() === id);
	const price = catalogPrice(exact?.cost);
	if (price) return price;
	const prices = entries.filter((model) => model.canonical_model_id?.toLowerCase() === canonical).map((model) => catalogPrice(model.cost)).filter((price) => price !== void 0);
	const first = prices[0];
	return prices.length && prices.every((price) => price.input === first.input && price.output === first.output && price.cache.read === first.cache.read && price.cache.write === first.cache.write) ? first : void 0;
};
// src/catalog.ts
/** Whether any model Magpie lists has no price in any source, which asks for a fresher catalog. */
const hasUnpricedModel = (inventory) => inventory.some((entry) => entry.models.some((model) => model.cost.length === 0 && !model.modelID.startsWith("group/") && !model.modelID.startsWith("auto/")));
/** Routing groups are named by their own source rather than by a member vendor. */
const routingGroupName = (source) => source === "group" ? "Group" : source === "auto" ? "Auto" : void 0;
const routingGroupKey = (id) => {
	if (id.startsWith("group/")) return id.slice(6);
	if (id.startsWith("auto/")) return `auto-${id.slice(5)}`;
};
const reasoningVariants = (row, anthropic) => {
	if (row.reasoning === false) return [];
	const levels = (row.reasoning_levels?.length ? row.reasoning_levels : void 0) ?? row.supported_reasoning_levels?.map((level) => typeof level === "string" ? level : level.effort) ?? [];
	return [...new Set(levels)].filter((effort) => effort && effort !== "default").map((effort) => ({
		id: effort,
		settings: anthropic ? effort === "none" ? { thinking: { type: "disabled" } } : {
			thinking: { type: "adaptive" },
			effort
		} : { reasoningEffort: effort }
	}));
};
const pricingProvider = (owner) => {
	const id = owner.toLowerCase();
	if (id === "workbuddy") return "codebuddy";
	return [
		"astra",
		"boxai",
		"codebuddy",
		"cursor",
		"imate",
		"kalm"
	].find((provider) => provider === id);
};
const normalizeProviderName = (name) => name.replace(/\bremote[- ]magpie\b/gi, "Remote Magpie");
const providerName = (model) => {
	const label = model.magpie_label?.split(" · ").slice(1).join(" · ");
	return normalizeProviderName(label || ({
		cursor: "Cursor",
		workbuddy: "WorkBuddy"
	}[model.owned_by] ?? model.owned_by));
};
const hopName = (hop) => {
	const known = providerName({
		id: hop,
		owned_by: hop
	});
	if (known !== hop) return known;
	return hop.split("-").filter(Boolean).map((word) => /^[a-z]{1,3}$/i.test(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)).join(" ");
};
/** The gateway's own name for the innermost hop: `… › Claude Code` or an older `model · Hop · Owner`. */
const leafHopHint = (row) => {
	const parts = row.magpie_label?.split(" · ") ?? [];
	const tail = parts.length === 2 ? parts[1].split(" › ") : [];
	if (tail.length > 1) return tail[tail.length - 1].trim() || void 0;
	if (parts.length === 3) return parts[1].trim() || void 0;
};
/**
* Every gateway hop between the owner and the model id is its own provider, however deep:
* `remote-magpie/vps-us/cursor/gpt-5.1` lives under `remote-magpie/vps-us/cursor`.
* The model id is always the last segment.
*/
const nestedProvider = (row) => {
	const prefix = `${row.owned_by}/`;
	if (!row.id.startsWith(prefix)) return;
	const hops = row.id.slice(prefix.length).split("/");
	hops.pop();
	if (hops.length === 0 || hops.some((hop) => hop.length === 0)) return;
	const names = hops.map((hop) => hopName(hop));
	const leaf = hops[hops.length - 1];
	names[names.length - 1] = routingGroupName(leaf) ?? leafHopHint(row) ?? names[names.length - 1];
	return {
		id: `${row.owned_by}/${hops.join("/")}`,
		name: [...names.reverse(), normalizeProviderName(row.owned_by)].join(" · ")
	};
};
/** Magpie writes context windows as `Claude Opus 5.5 @ 1m`. The picker shows `@1m`. */
const displayName = (name) => name.replace(/@\s+(\d+(?:k|m))/gi, "@$1");
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const invalidOptions = (path, reason) => /* @__PURE__ */ new Error(`Magpie 插件的 options 无效（opencode.jsonc → plugins → ${path}）：${reason}。`);
const requiredString = (value, path) => {
	if (typeof value !== "string" || value.length === 0) throw invalidOptions(path, "必须是非空字符串");
	return value;
};
const parseGroups = (value) => {
	if (value === void 0) return [];
	if (!Array.isArray(value)) throw invalidOptions("options.groups", "必须是数组");
	return value.map((entry, index) => {
		const path = `options.groups[${index}]`;
		if (!isRecord(entry)) throw invalidOptions(path, "必须是对象");
		for (const key of Object.keys(entry)) if (key !== "prefix" && key !== "id" && key !== "name") throw invalidOptions(`${path}.${key}`, "不是已知字段");
		return {
			prefix: requiredString(entry.prefix, `${path}.prefix`),
			id: requiredString(entry.id, `${path}.id`),
			name: requiredString(entry.name, `${path}.name`)
		};
	});
};
/** Base for order weights so time.released stays a plausible timestamp instead of 1970. */
const RELEASED_BASE = Date.UTC(2025, 0, 1);
const parseOrder = (value) => {
	if (value === void 0) return /* @__PURE__ */ new Map();
	if (!isRecord(value)) throw invalidOptions("options.order", "必须是对象");
	const order = /* @__PURE__ */ new Map();
	for (const [providerID, ids] of Object.entries(value)) {
		const path = `options.order.${providerID}`;
		if (!Array.isArray(ids)) throw invalidOptions(path, "必须是模型 id 数组");
		const weights = /* @__PURE__ */ new Map();
		for (const [index, id] of ids.entries()) {
			const modelID = requiredString(id, `${path}[${index}]`);
			if (!weights.has(modelID)) weights.set(modelID, RELEASED_BASE + 1e3 - index * 10);
		}
		order.set(providerID, weights);
	}
	return order;
};
/** Read presentation once. Invalid options fail startup instead of being skipped. */
const parsePresentation = (options) => {
	if (options === void 0) return {
		groups: [],
		order: /* @__PURE__ */ new Map()
	};
	if (!isRecord(options)) throw invalidOptions("options", "必须是对象");
	for (const key of Object.keys(options)) if (key !== "groups" && key !== "order" && key !== "remote" && key !== "agentID") throw invalidOptions(`options.${key}`, "不是已知字段");
	return {
		groups: parseGroups(options.groups),
		order: parseOrder(options.order)
	};
};
const parseGatewayOptions = (options) => {
	if (!isRecord(options) || !Object.hasOwn(options, "gateways")) return void 0;
	if (Object.keys(options).length !== 1) throw invalidOptions("options.gateways", "请将其他选项放在各网关配置内");
	if (!Array.isArray(options.gateways) || options.gateways.length === 0) throw invalidOptions("options.gateways", "必须是非空数组");
	return options.gateways.map((entry, index) => {
		if (!isRecord(entry)) throw invalidOptions(`options.gateways[${index}]`, "必须是对象");
		return entry;
	});
};
const modelCost = (row, group, catalog) => {
	const lastSlash = row.id.lastIndexOf("/");
	const pricingID = row.id.slice(lastSlash + 1).replace(/@\d+(?:k|m)$/i, "");
	const innerVendor = row.id.slice(row.id.indexOf("/") + 1, lastSlash);
	const pricingProv = pricingProvider(innerVendor || row.owned_by);
	const builtin = group ? void 0 : getModelPricing(pricingID, pricingProv);
	if (builtin) return {
		cost: builtin,
		source: "builtin"
	};
	if (row.magpie_price) return {
		cost: row.magpie_price,
		source: "magpie"
	};
	const vendor = innerVendor || row.owned_by;
	const catalogMaker = vendor.toLowerCase() === "workbuddy" ? "codebuddy" : vendor;
	const listed = group ? void 0 : lookupCatalogPrice(catalog, catalogMaker, pricingID);
	if (listed) return {
		cost: listed,
		source: "models.dev"
	};
	return {
		cost: void 0,
		source: "none"
	};
};
const buildInventory = (rows, baseURL, options = {}) => {
	const providers = /* @__PURE__ */ new Map();
	const apiKey = options.apiKey ?? "magpie";
	const fastModelIDs = new Set(options.fastModelIDs);
	const presentation = options.presentation ?? {
		groups: [],
		order: /* @__PURE__ */ new Map()
	};
	const buckets = [...presentation.groups].sort((left, right) => right.prefix.length - left.prefix.length);
	for (const row of rows) if (row.service_tiers?.some((tier) => (typeof tier === "string" ? tier : tier.id) === "priority")) fastModelIDs.add(row.id);
	rows.filter((row) => !row.kind && row.id.includes("/")).forEach((row) => {
		const source = row.id.slice(0, row.id.indexOf("/"));
		const groupKey = routingGroupKey(row.id);
		const group = groupKey !== void 0;
		const bucket = groupKey ? buckets.find((entry) => groupKey.length > entry.prefix.length && groupKey.startsWith(entry.prefix)) : void 0;
		const nested = group ? void 0 : nestedProvider(row);
		const owner = group ? bucket?.id ?? source : nested?.id ?? row.owned_by;
		const providerID = `magpie-${encodeURIComponent(owner)}`;
		const modelID = bucket && groupKey ? groupKey.slice(bucket.prefix.length) : groupKey ?? row.id.slice(row.id.indexOf("/") + 1);
		const { cost } = modelCost(row, group, options.catalog);
		const model = toClassicModelInfo(providerID, modelID, {
			id: row.id,
			name: displayName(row.display_name ?? modelID),
			cost,
			limit: {
				context: row.context_window || 256e3,
				output: row.max_output_tokens || 32e3
			},
			modalities: row.modalities,
			tool_call: true
		});
		const anthropic = row.native_endpoints?.includes("/v1/messages");
		const responses = !anthropic && row.native_endpoints?.includes("/v1/responses");
		model.package = anthropic ? "@opencode/ai/providers/anthropic-compatible" : responses ? "@opencode/ai/providers/openai-compatible/responses" : "@opencode/ai/providers/openai-compatible";
		model.settings = {
			baseURL,
			apiKey,
			transport: "http"
		};
		model.variants = reasoningVariants(row, !!anthropic);
		model.time = { released: presentation.order.get(providerID)?.get(model.id) ?? 0 };
		const entry = providers.get(providerID) ?? {
			info: {
				id: providerID,
				name: bucket ? bucket.name : group ? `Magpie ${routingGroupName(source)}` : nested?.name ?? providerName(row),
				activation: "enabled",
				package: "@opencode/ai/providers/openai-compatible",
				settings: {
					baseURL,
					apiKey,
					transport: "http"
				},
				headers: {
					Authorization: `Bearer ${apiKey}`,
					"X-Magpie-Agent": options.agentID ?? "opencode"
				}
			},
			models: [],
			modelIds: /* @__PURE__ */ new Set()
		};
		if (!entry.modelIds.has(model.id)) {
			entry.models.push(model);
			entry.modelIds.add(model.id);
		}
		providers.set(providerID, entry);
	});
	const rowByWireId = new Map(rows.map((row) => [row.id, row]));
	return [...providers.values()].map((entry) => {
		const ids = new Set(entry.models.map((model) => model.id));
		return {
			...entry,
			models: entry.models.flatMap((model) => {
				if (!fastModelIDs.has(model.modelID) || /-fast(?:@\d+[km])?$/i.test(model.id) || ids.has(`${model.id.replace(/@\d+(?:k|m)$/i, "")}-fast`)) return [model];
				const row = rowByWireId.get(model.modelID);
				const fastKey = `${model.id.replace(/@\d+(?:k|m)$/i, "")}-fast`;
				const fastPrice = row && routingGroupKey(row.id) === void 0 && resolveModelPricingKey(fastKey)?.endsWith("-fast") ? getModelPricing(fastKey, pricingProvider(row.owned_by)) : void 0;
				return [model, {
					...model,
					id: `${model.id}-fast`,
					cost: fastPrice ? normalizeModelCosts(fastPrice) : model.cost,
					name: `${model.name} Fast`,
					body: {
						...model.body,
						service_tier: "priority"
					}
				}];
			})
		};
	});
};
// src/fast-models.ts
/** Older gateways omit Cursor's fast flag from /v1/models; read only capability metadata. */
let cached = null;
const loadFastModelIDs = () => {
	if (!cached) cached = _load();
	return cached;
};
const _load = async () => {
	const path = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "magpie", "plugin-providers.json");
	const ids = /* @__PURE__ */ new Set();
	try {
		const providers = JSON.parse(await readFile(path, "utf8"));
		if (!Array.isArray(providers)) return ids;
		for (const provider of providers) {
			if (typeof provider?.id !== "string" || !Array.isArray(provider.models)) continue;
			for (const model of provider.models) {
				if (typeof model?.id !== "string") continue;
				if (Array.isArray(model.serviceTiers) && model.serviceTiers.includes("priority") || provider.id === "cursor" && model.fast === true) ids.add(`${provider.id}/${model.id}`);
			}
		}
	} catch {}
	return ids;
};
// src/gateway.ts
const INSTALL_MESSAGE = "未安装 Magpie，请先从 https://usemagpie.ai/zh/ 安装并登录所需服务，再使用此插件。";
/** Explicit remote URLs are API bases, including any reverse-proxy prefix and version path. */
const resolveConnection = async (options) => {
	const agentID = options?.agentID ?? "opencode";
	if (typeof agentID !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(agentID)) throw new Error("Magpie options.agentID must be a lowercase identifier (1-64 characters).");
	const remote = options?.remote;
	if (remote === void 0) {
		const localURL = await resolveBaseURL();
		return {
			agentID,
			baseURL: `${localURL}/v1`,
			token: "magpie",
			remote: false,
			ensure: () => ensureGateway(localURL)
		};
	}
	const invalid = (field, reason) => /* @__PURE__ */ new Error(`Magpie 插件的 options.remote${field} 无效：${reason}。`);
	if (typeof remote !== "object" || remote === null || Array.isArray(remote)) throw invalid("", "必须是包含 baseURL 和 token 的对象");
	const value = remote;
	if (Object.keys(value).some((key) => key !== "baseURL" && key !== "token")) throw invalid("", "仅支持 baseURL 和 token 字段");
	let url;
	try {
		if (typeof value.baseURL !== "string" || value.baseURL.trim() !== value.baseURL) throw new Error();
		url = new URL(value.baseURL);
		if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
	} catch {
		throw invalid(".baseURL", "必须是完整 HTTP(S) API 基地址，不能包含用户名、密码、查询参数或片段");
	}
	if (typeof value.token !== "string" || !/^[\x21-\x7e]+$/.test(value.token)) throw invalid(".token", "必须是非空 token，不能包含空格或控制字符");
	return {
		agentID,
		baseURL: url.href.replace(/\/+$/, ""),
		token: value.token,
		remote: true,
		ensure: async () => {}
	};
};
const resolveBaseURL = async () => {
	if (process.env.MAGPIE_ADDR) {
		const normalized = process.env.MAGPIE_ADDR.replace(/^\[::\](:\d+)?$/, (_, port) => `127.0.0.1${port ?? ""}`).replace(/^::(\d*)$/, (_, port) => `127.0.0.1${port ? `:${port}` : ""}`).replace(/^:(?=\d)/, "127.0.0.1:");
		const url = new URL(normalized.includes("://") ? normalized : `http://${normalized}`);
		if (url.hostname === "0.0.0.0") url.hostname = "127.0.0.1";
		if (![
			"127.0.0.1",
			"localhost",
			"[::1]"
		].includes(url.hostname)) throw new Error("Magpie 自动启动仅支持本机 MAGPIE_ADDR。");
		return url.origin;
	}
	const path = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "magpie", "settings.json");
	const port = (await readFile(path, "utf8").then((text) => JSON.parse(text)).catch((error) => {
		if (error.code === "ENOENT") return {};
		throw error;
	})).port || 3425;
	if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Magpie settings.json 中的 port 无效。");
	return `http://127.0.0.1:${port}`;
};
const findExecutable = async () => {
	const binary = process.platform === "win32" ? "magpie.exe" : "magpie";
	const candidates = [
		...(process.env.PATH ?? "").split(delimiter).filter(Boolean).map((path) => join(path, binary)),
		join(homedir(), ".local", "bin", binary),
		...process.platform === "darwin" ? [
			"/opt/homebrew/bin/magpie",
			"/usr/local/bin/magpie",
			"/Applications/Magpie.app/Contents/MacOS/magpie",
			join(homedir(), "Applications/Magpie.app/Contents/MacOS/magpie")
		] : []
	];
	const executable = (await Promise.all(candidates.map(async (path) => await access(path, constants.X_OK).then(() => path, () => void 0)))).find(Boolean);
	if (!executable) return void 0;
	return await realpath(executable).catch(() => executable);
};
const probeGateway = async (baseURL) => {
	let response;
	try {
		response = await fetch(baseURL, {
			signal: AbortSignal.timeout(1500),
			redirect: "error"
		});
	} catch {
		return false;
	}
	const info = await response.json().catch(() => void 0);
	if (!response.ok || info?.name !== "magpie") throw new Error(`${baseURL} 已被非 Magpie 服务占用。`);
	return true;
};
/**
* How to bring the gateway up when nothing is listening.
*
* `magpie serve` runs the gateway with no window, and only a window can show Magpie's Routing
* view. A windowless gateway that wins the port keeps Magpie's own app from starting one — the
* app does not take the port back, it just reports that routing cannot be watched there. On
* macOS the bundled executable is the app, which serves the gateway as well and keeps the
* Routing view available.
*
* `--web` is not an option here: it opens a second listener on a fixed port, and when that port
* is taken the whole gateway exits instead of just the page.
*/
const gatewayArgs = (executable) => {
	const app = /[\\/]magpie\.app[\\/]/i.test(executable);
	return process.platform === "darwin" && app ? ["tray"] : ["serve"];
};
/**
* The commands to try, in order, when nothing is listening.
*
* The app is preferred on macOS because only it has a window, and a window is what shows the
* Routing view. It needs a GUI session, though: a Mac reached over SSH, or one where OpenCode
* runs as a daemon, has none, and `magpie tray` then exits without serving. The windowless
* gateway has no such requirement, which is why it stays as the fallback rather than being
* replaced.
*/
const startAttempts = (executable) => {
	const preferred = gatewayArgs(executable);
	return preferred[0] === "tray" ? [preferred, ["serve"]] : [preferred];
};
const startGateway = async (executable, args) => {
	const state = { failed: false };
	await new Promise((resolve, reject) => {
		const child = spawn(executable, args, {
			detached: true,
			stdio: "ignore",
			windowsHide: true
		});
		child.once("error", reject);
		child.once("exit", (code, signal) => {
			state.failed = code !== null && code !== 0 || signal != null;
		});
		child.once("spawn", () => {
			child.unref();
			resolve();
		});
	});
	return state;
};
/** Polls until the gateway answers, or gives up after `tries` half-second waits. */
const waitForGateway = async (baseURL, tries, state) => {
	for (let remaining = tries; remaining >= 0; remaining -= 1) {
		if (await probeGateway(baseURL)) return true;
		if (state.failed) return false;
		if (remaining === 0) return false;
		await setTimeout$1(500);
	}
	return false;
};
const starting = /* @__PURE__ */ new Map();
const ensureGateway = async (baseURL) => {
	if (await probeGateway(baseURL)) return;
	const pending = starting.get(baseURL);
	if (pending) return pending;
	const task = (async () => {
		const executable = await findExecutable();
		if (!executable) throw new Error(INSTALL_MESSAGE);
		for (const args of startAttempts(executable)) {
			const state = await startGateway(executable, args);
			if (await waitForGateway(baseURL, args[0] === "tray" ? 60 : 30, state)) return;
			if (args[0] === "tray" && !state.failed) throw new Error("Magpie app 网关尚未就绪，请在 app 中检查网关状态；未启动无窗口服务，以免抢占端口。");
		}
		throw new Error("Magpie 网关启动超时，请运行 magpie serve 查看错误。");
	})();
	starting.set(baseURL, task);
	try {
		await task;
	} finally {
		starting.delete(baseURL);
	}
};
const fetchModels = async (baseURL, token = "magpie", agentID = "opencode") => {
	const response = await fetch(`${baseURL}/models`, {
		headers: {
			Authorization: `Bearer ${token}`,
			"X-Magpie-Prices": "1",
			"X-Magpie-Agent": agentID
		},
		redirect: "error",
		signal: AbortSignal.timeout(15e3)
	});
	if (!response.ok) throw new Error(`Magpie 模型发现失败：HTTP ${response.status}`);
	const body = await response.json().catch(() => void 0);
	if (!Array.isArray(body?.data) || body.data.some((model) => !model || typeof model.id !== "string")) throw new Error("Magpie models 接口返回了无效的模型目录。");
	return body.data;
};
// src/commands.ts
const formatTime = (ms) => ms === null ? "never" : new Date(ms).toISOString();
const countModels = (inventory) => {
	let total = 0;
	for (const entry of inventory) total += entry.models.length;
	return total;
};
const formatStatus = (state) => {
	const inventories = state.getInventories();
	let providers = 0;
	let models = 0;
	for (const inv of inventories) {
		providers += inv.length;
		models += countModels(inv);
	}
	const lines = ["Magpie plugin runtime status", ""];
	lines.push(`gateways: ${state.gateways.length}`);
	lines.push(`refreshing: ${state.isRefreshing() ? "yes" : "no"}`);
	lines.push(`last refresh: ${formatTime(state.getLastRefresh())}`);
	lines.push(`providers: ${providers}`);
	lines.push(`models: ${models}`);
	state.gateways.forEach((gw, i) => {
		const inv = inventories[i] ?? [];
		lines.push("");
		lines.push(`gateway #${i + 1} (${gw.connection.remote ? "remote" : "local"})`);
		lines.push(`  baseURL: ${gw.connection.baseURL}`);
		lines.push(`  agentID: ${gw.connection.agentID ?? "opencode"}`);
		lines.push(`  providers: ${inv.length}, models: ${countModels(inv)}`);
	});
	return lines.join("\n");
};
const formatList = (state) => {
	const inventories = state.getInventories();
	if (inventories.length === 0 || inventories.every((inv) => inv.length === 0)) return [
		"Magpie discovered models",
		"",
		"(no models; check gateway or wait for refresh)"
	].join("\n");
	const lines = ["Magpie discovered models"];
	state.gateways.forEach((gw, i) => {
		const inv = inventories[i] ?? [];
		if (inv.length === 0) {
			lines.push("");
			lines.push(`gateway #${i + 1} ${gw.connection.baseURL}: no models`);
			return;
		}
		lines.push("");
		lines.push(`gateway #${i + 1} ${gw.connection.baseURL}`);
		for (const { info, models } of inv) {
			lines.push(`  ${info.name} (${info.id})`);
			for (const model of models) lines.push(`    - ${model.modelID}  ${model.name}`);
		}
	});
	return lines.join("\n");
};
const formatGateways = (state) => {
	if (state.gateways.length === 0) return [
		"Magpie gateways",
		"",
		"(none configured)"
	].join("\n");
	const lines = ["Magpie gateways"];
	state.gateways.forEach((gw, i) => {
		lines.push("");
		lines.push(`#${i + 1}`);
		lines.push(`  type: ${gw.connection.remote ? "remote" : "local"}`);
		lines.push(`  baseURL: ${gw.connection.baseURL}`);
		lines.push(`  agentID: ${gw.connection.agentID ?? "opencode"}`);
	});
	return lines.join("\n");
};
const modelIDSet = (inventories) => {
	const ids = /* @__PURE__ */ new Set();
	for (const inv of inventories) for (const { models } of inv) for (const model of models) ids.add(model.modelID);
	return ids;
};
const countProviders = (inventories) => {
	let total = 0;
	for (const inv of inventories) total += inv.length;
	return total;
};
const formatRefresh = (before, after, inventories, ms) => {
	let added = 0;
	for (const id of after) if (!before.has(id)) added++;
	let removed = 0;
	for (const id of before) if (!after.has(id)) removed++;
	return [
		"Magpie catalog refreshed",
		"",
		`last refresh: ${formatTime(ms)}`,
		`providers: ${countProviders(inventories)}`,
		`models: ${after.size}`,
		`added: ${added}`,
		`removed: ${removed}`
	].join("\n");
};
const runMagpieAction = async (state, rawArg) => {
	const arg = rawArg.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
	if (arg === "list") return {
		status: "report",
		message: formatList(state)
	};
	if (arg === "gateways") return {
		status: "report",
		message: formatGateways(state)
	};
	if (arg === "refresh") {
		if (state.isRefreshing()) return {
			status: "report",
			message: `${formatStatus(state)}\n\nalready refreshing`
		};
		const before = modelIDSet(state.getInventories());
		try {
			await state.refreshNow();
			const after = modelIDSet(state.getInventories());
			return {
				status: "ok",
				message: formatRefresh(before, after, state.getInventories(), state.getLastRefresh())
			};
		} catch (error) {
			return {
				status: "error",
				message: `${formatStatus(state)}\n\nrefresh failed: ${error instanceof Error ? error.message : String(error)}`
			};
		}
	}
	return {
		status: "report",
		message: formatStatus(state)
	};
};
// src/image.ts
/** The image models Magpie draws with: only a caller that asks (X-Magpie-Drawers) is told of them. */
const listImageModels = async (connection, signal) => {
	await connection.ensure();
	const response = await fetch(`${connection.baseURL}/models`, {
		headers: {
			Authorization: `Bearer ${connection.token}`,
			"X-Magpie-Drawers": "1",
			"X-Magpie-Agent": connection.agentID ?? "opencode"
		},
		redirect: "error",
		signal: AbortSignal.any([AbortSignal.timeout(15e3), ...signal ? [signal] : []])
	});
	if (!response.ok) throw new Error(`Magpie 模型列表失败：HTTP ${response.status}`);
	const rows = ((await response.json().catch(() => void 0))?.data ?? []).flatMap((row) => row.kind === "image" && typeof row.id === "string" ? [{
		id: row.id,
		name: typeof row.display_name === "string" ? row.display_name : row.id
	}] : []);
	return withoutRemoteCopies(rows);
};
/** Another Magpie's copy of a model this one lists too adds nothing to choose from. */
const withoutRemoteCopies = (rows) => {
	const ids = new Set(rows.map((row) => row.id));
	return rows.filter((row) => !(row.id.startsWith("remote-magpie/") && ids.has(row.id.slice(14))));
};
/** Merges every gateway's list by model id; a later gateway wins a shared id. */
const collectModels = async (connections, load, signal) => {
	const results = await Promise.allSettled(connections.map(async (connection) => ({
		connection,
		models: await load(connection, signal)
	})));
	if (results.length === 0) return /* @__PURE__ */ new Map();
	signal.throwIfAborted();
	const catalog = /* @__PURE__ */ new Map();
	for (const result of results) {
		if (result.status === "rejected") continue;
		const { connection, models } = result.value;
		for (const { id, name } of models) catalog.set(id, {
			name,
			connection
		});
	}
	if (results.every((result) => result.status === "rejected")) throw new AggregateError(results.map((result) => result.reason), "All image gateways failed");
	return catalog;
};
const extension = (bytes) => bytes.subarray(0, 4).equals(Buffer.from([
	137,
	80,
	78,
	71
])) ? ".png" : bytes.subarray(0, 3).equals(Buffer.from([
	255,
	216,
	255
])) ? ".jpg" : bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP" ? ".webp" : bytes.subarray(0, 3).toString("latin1") === "GIF" ? ".gif" : ".png";
/** Draws one image through Magpie's /images/generations and keeps it in the temp folder. */
const drawImage = async (connection, input, signal) => {
	await connection.ensure();
	const response = await fetch(`${connection.baseURL}/images/generations`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${connection.token}`,
			"Content-Type": "application/json",
			"X-Magpie-Agent": connection.agentID ?? "opencode"
		},
		body: JSON.stringify({
			prompt: input.prompt,
			...input.model ? { model: input.model } : {},
			...input.size ? { size: input.size } : {},
			...input.quality ? { quality: input.quality } : {},
			n: 1,
			response_format: "b64_json"
		}),
		redirect: "error",
		signal: AbortSignal.any([AbortSignal.timeout(6e5), ...signal ? [signal] : []])
	});
	const body = await response.json().catch(() => void 0);
	if (!response.ok) throw new Error(body?.error?.message ?? `Magpie 生图失败：HTTP ${response.status}`);
	const image = body?.data?.[0];
	let bytes;
	if (image?.b64_json) bytes = Buffer.from(image.b64_json, "base64");
	else if (image?.url) {
		const download = await fetch(image.url, {
			redirect: "error",
			signal: AbortSignal.any([AbortSignal.timeout(3e4), ...signal ? [signal] : []])
		});
		if (!download.ok) throw new Error(`Magpie 图片下载失败：HTTP ${download.status}`);
		bytes = Buffer.from(await download.arrayBuffer());
	}
	if (!bytes?.length) throw new Error("Magpie 没有返回图片。");
	const folder = join(tmpdir(), "magpie-images");
	await mkdir(folder, { recursive: true });
	const path = join(folder, `image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension(bytes)}`);
	await writeFile(path, bytes);
	return {
		path,
		model: body?.model ?? input.model
	};
};
/** A markdown link for the saved file; a path with spaces or brackets goes in angle brackets so it still parses. */
const markdownLink = (prefix, path) => `${prefix}(${/[\s()[\]]/.test(path) ? `<${path}>` : path})`;
/** `![]()` for the saved file. */
const markdownImage = (path) => markdownLink("![image]", path);
const NAMESPACE = "magpie";
/** One call to the model's code mode: found with `search`, never listed in its context. */
const registerImageTools = (editor, connections) => {
	if (connections.length === 0) return;
	const defaultConnection = connections[connections.length - 1];
	const list = (signal) => collectModels(connections, listImageModels, signal);
	const options = {
		namespace: NAMESPACE,
		codemode: true
	};
	editor.add({
		name: "image_list",
		description: "List the image models Magpie can draw with, one provider/model id per line.",
		input: {
			type: "object",
			properties: {},
			additionalProperties: false
		},
		options,
		execute: async (_input, context) => {
			const models = await list(context.signal);
			return { content: models.size ? Array.from(models, ([id, { name }]) => `${id}  ${name}`).join("\n") : "No image model is available in Magpie." };
		}
	});
	editor.add({
		name: "image_gen",
		description: "Draw one image through Magpie and save it. Returns it as a Markdown image. Load skill magpie-image-generate first.",
		input: {
			type: "object",
			properties: {
				prompt: {
					type: "string",
					minLength: 1
				},
				model: {
					type: "string",
					description: "provider/model from image_list; omit for Magpie’s default."
				},
				size: {
					type: "string",
					description: "16:9, 9:16, 1:1 or WIDTHxHEIGHT."
				},
				quality: {
					type: "string",
					description: "low, medium, high or auto."
				}
			},
			required: ["prompt"],
			additionalProperties: false
		},
		options,
		execute: async (input, context) => {
			const draw = input;
			let connection = defaultConnection;
			if (draw.model && connections.length > 1) {
				const match = (await list(context.signal)).get(draw.model);
				if (!match) throw new Error(`Magpie 生图模型不可用：${draw.model}`);
				connection = match.connection;
			}
			const { path, model } = await drawImage(connection, draw, context.signal);
			return { content: `${markdownImage(path)}${model ? `\n(${model})` : ""}` };
		}
	});
};
const IMAGE_SKILL_ID = "magpie-image-generate";
const SKILL$1 = [
	"# Magpie image generation",
	"",
	"Tools: `tools.magpie.image_list`, `tools.magpie.image_gen` (code mode).",
	"",
	"1. Pick the model. Use the one the user named; otherwise omit `model` and Magpie draws with its default. To see what exists, call `image_list` and copy an id from it.",
	"   Done when you hold a model id or have chosen the default.",
	"2. Write the prompt: subject, style, composition, colours, and any text to render verbatim. Size `16:9`, `9:16`, `1:1` or `WIDTHxHEIGHT`; quality `low` for drafts, `high` for finals.",
	"   Some models take only an exact `WIDTHxHEIGHT` such as `1024x1024`: after a size error, retry with that.",
	"   Done when the prompt is non-empty.",
	"3. Call `image_gen` once. It waits until the image is saved, which can take minutes, and returns a Markdown image `![image](<path>)`.",
	"   If it fails because that model is unavailable (quota, credits, a reset time, not served, unsupported size), do not retry it: call `image_list`, pick another model, preferably from another provider, and call `image_gen` again. Try at most three models.",
	"   Done when you have a Markdown image line, or every tried model has failed.",
	"4. Put the Markdown image in your reply body as it is, and name the model that drew it. Copy the file into the project with the shell when the user wants it there. If every model failed, tell the user each failure as written, including any reset time.",
	"",
	"Each image spends the user’s credits: after a success, generate again only if the user asks."
].join("\n");
const registerImageSkill = (editor, path) => {
	editor.add({
		id: IMAGE_SKILL_ID,
		name: IMAGE_SKILL_ID,
		description: "Magpie image generation: load before drawing or generating any image, picture, illustration or icon.",
		path,
		content: SKILL$1
	});
};
// src/video.ts
const MAX_RETRY_DELAY_MS = 6e4;
const MAX_RETRIES = 8;
const FAILED = /* @__PURE__ */ new Set([
	"failed",
	"cancelled",
	"canceled",
	"expired",
	"error",
	"rejected"
]);
const DONE = /* @__PURE__ */ new Set([
	"completed",
	"succeeded",
	"success",
	"done",
	"complete"
]);
const headers = (connection) => ({
	Authorization: `Bearer ${connection.token}`,
	"X-Magpie-Agent": connection.agentID ?? "opencode"
});
/** The video models Magpie generates with. */
const listVideoModels = async (connection, signal) => {
	await connection.ensure();
	const response = await fetch(`${connection.baseURL}/models?kind=video`, {
		headers: headers(connection),
		redirect: "error",
		signal: AbortSignal.any([AbortSignal.timeout(15e3), ...signal ? [signal] : []])
	});
	if (!response.ok) throw new Error(`Magpie 视频模型列表失败：HTTP ${response.status}`);
	const body = await response.json().catch(() => void 0);
	return withoutRemoteCopies((body?.data ?? []).flatMap((row) => row.kind === "video" && typeof row.id === "string" ? [{
		id: row.id,
		name: typeof row.display_name === "string" ? row.display_name : row.id
	}] : []));
};
const wait = (ms, signal) => new Promise((resolve, reject) => {
	const abortError = () => signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
	if (signal.aborted) return reject(abortError());
	const onAbort = () => {
		clearTimeout(timer);
		reject(abortError());
	};
	const timer = setTimeout(() => {
		signal.removeEventListener("abort", onAbort);
		resolve();
	}, ms);
	signal.addEventListener("abort", onAbort, { once: true });
});
/** How long Magpie asks to wait before asking again; undefined when it gives no usable hint. */
const retryDelay = (response) => {
	const value = response.headers.get("retry-after")?.trim();
	if (!value) return void 0;
	const seconds = Number(value);
	const ms = Number.isFinite(seconds) ? seconds * 1e3 : Date.parse(value) - Date.now();
	return Number.isNaN(ms) ? void 0 : Math.min(Math.max(ms, 0), MAX_RETRY_DELAY_MS);
};
/** A 429 or 503 that says when to come back is waited out; without that hint it is Magpie's refusal. */
const request = async (connection, path, init, signal) => {
	for (let attempt = 0;; attempt++) {
		const response = await fetch(`${connection.baseURL}${path}`, {
			...init,
			headers: {
				...headers(connection),
				...init.body === void 0 ? {} : { "Content-Type": "application/json" }
			},
			redirect: "error",
			signal
		});
		const delay = response.status === 429 || response.status === 503 ? retryDelay(response) : void 0;
		if (delay === void 0 || attempt >= MAX_RETRIES) return response;
		await response.body?.cancel().catch(() => {});
		await wait(delay, signal);
	}
};
const readJob = async (response, fallback) => {
	const body = await response.json().catch(() => void 0);
	if (!response.ok) throw new Error(body?.error?.message ?? `${fallback}：HTTP ${response.status}`);
	return body ?? {};
};
/** Generates one video through Magpie's /videos, waits for it, and keeps the mp4 in the temp folder. */
const drawVideo = async (connection, input, signal, timing = {}) => {
	await connection.ensure();
	const timeoutMs = timing.timeoutMs ?? 12e5;
	const deadline = AbortSignal.timeout(timeoutMs);
	const combined = AbortSignal.any([deadline, ...signal ? [signal] : []]);
	let id;
	try {
		const { seconds, ...rest } = input;
		let job = await readJob(await request(connection, "/videos", {
			method: "POST",
			body: JSON.stringify({
				...rest,
				...seconds === void 0 ? {} : { seconds: String(seconds) }
			})
		}, combined), "Magpie 视频生成失败");
		id = job.id;
		if (!id) throw new Error("Magpie 没有返回视频任务。");
		const model = job.model;
		for (;;) {
			const status = job.status?.toLowerCase() ?? "";
			if (FAILED.has(status)) throw new Error(job.error?.message ?? `Magpie 视频生成失败：任务${status}`);
			if (DONE.has(status)) break;
			await wait(timing.pollMs ?? 3e3, combined);
			job = await readJob(await request(connection, `/videos/${encodeURIComponent(id)}`, {}, combined), "Magpie 视频任务查询失败");
		}
		const download = await request(connection, `/videos/${encodeURIComponent(id)}/content`, {}, combined);
		if (!download.ok) {
			const body = await download.json().catch(() => void 0);
			throw new Error(body?.error?.message ?? `Magpie 视频下载失败：HTTP ${download.status}`);
		}
		const bytes = Buffer.from(await download.arrayBuffer());
		if (!bytes.length) throw new Error("Magpie 没有返回视频。");
		const folder = join(tmpdir(), "magpie-videos");
		await mkdir(folder, { recursive: true });
		const path = join(folder, `video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);
		await writeFile(path, bytes);
		return {
			path,
			model: job.model ?? model ?? input.model,
			id
		};
	} catch (error) {
		if (deadline.aborted && !signal?.aborted) throw new Error(`Magpie 视频生成超过 ${Math.round(timeoutMs / 6e4)} 分钟仍未完成${id ? `（任务 ${id}）` : ""}。`);
		throw error;
	}
};
/** A link to the saved file. */
const markdownVideo = (path) => markdownLink("[video]", path);
const registerVideoTools = (editor, connections) => {
	if (connections.length === 0) return;
	const defaultConnection = connections[connections.length - 1];
	const list = (signal) => collectModels(connections, listVideoModels, signal);
	const options = {
		namespace: NAMESPACE,
		codemode: true
	};
	editor.add({
		name: "video_list",
		description: "List the video models Magpie can generate with, one provider/model id per line.",
		input: {
			type: "object",
			properties: {},
			additionalProperties: false
		},
		options,
		execute: async (_input, context) => {
			const models = await list(context.signal);
			return { content: models.size ? Array.from(models, ([id, { name }]) => `${id}  ${name}`).join("\n") : "No video model is available in Magpie." };
		}
	});
	editor.add({
		name: "video_gen",
		description: "Generate one video through Magpie and save it as mp4. Returns the file path and a Markdown link. Load skill magpie-video-generate first.",
		input: {
			type: "object",
			properties: {
				prompt: {
					type: "string",
					minLength: 1
				},
				model: {
					type: "string",
					description: "provider/model from video_list; omit for Magpie’s default."
				},
				seconds: {
					type: ["string", "integer"],
					description: "Length in seconds, such as 4, 8 or 12."
				},
				size: {
					type: "string",
					description: "WIDTHxHEIGHT such as 1280x720, or 16:9 / 9:16."
				},
				image: {
					type: "string",
					description: "First-frame image: an http(s) URL or a base64 data URI."
				},
				reference_images: {
					type: "array",
					items: { type: "string" },
					description: "Reference images: http(s) URLs or base64 data URIs."
				}
			},
			required: ["prompt"],
			additionalProperties: false
		},
		options,
		execute: async (input, context) => {
			const video = input;
			let connection = defaultConnection;
			if (video.model && connections.length > 1) {
				const match = (await list(context.signal)).get(video.model);
				if (!match) throw new Error(`Magpie 视频模型不可用：${video.model}`);
				connection = match.connection;
			}
			const { path, model } = await drawVideo(connection, video, context.signal);
			return { content: `${path}\n${markdownVideo(path)}${model ? `\n(${model})` : ""}` };
		}
	});
};
const VIDEO_SKILL_ID = "magpie-video-generate";
const SKILL = [
	"# Magpie video generation",
	"",
	"Tools: `tools.magpie.video_list`, `tools.magpie.video_gen` (code mode).",
	"",
	"1. Pick the model. Use the one the user named; otherwise omit `model` and Magpie generates with its default. To see what exists, call `video_list` and copy an id from it.",
	"   Done when you hold a model id or have chosen the default.",
	"2. Write the prompt: subject, action, camera movement, style, and any sound or dialogue. Optional `seconds` (such as `4`, `8`, `12`), `size` (`1280x720`, `720x1280`, `16:9`, `9:16`), `image` for the first frame and `reference_images` to guide the look; each image is an http(s) URL or a base64 data URI.",
	"   Some models take only fixed lengths or sizes: after a parameter error, retry with what the error lists.",
	"   Done when the prompt is non-empty.",
	"3. Call `video_gen` once. It submits the job, waits for it (often minutes; busy replies with Retry-After are waited out), downloads the mp4 and returns its path and a Markdown link `[video](<path>)`.",
	"   If it fails because that model is unavailable (quota, credits, a reset time, not served, unsupported length or size), do not retry it: call `video_list`, pick another model, preferably from another provider, and call `video_gen` again. Try at most three models.",
	"   Done when you have a saved file path, or every tried model has failed.",
	"4. Give the user the file path and the Markdown link as they are, and name the model that made it. Copy the file into the project with the shell when the user wants it there. If every model failed, tell the user each failure as written, including any reset time.",
	"",
	"Each video spends the user’s credits: after a success, generate again only if the user asks."
].join("\n");
const registerVideoSkill = (editor, path) => {
	editor.add({
		id: VIDEO_SKILL_ID,
		name: VIDEO_SKILL_ID,
		description: "Magpie video generation: load before generating any video, clip or animation.",
		path,
		content: SKILL
	});
};
// src/tools.ts
const registerMagpieTools = (editor, connections) => {
	editor.namespace({
		name: NAMESPACE,
		description: "Magpie image and video generation."
	});
	registerImageTools(editor, connections);
	registerVideoTools(editor, connections);
};
const registerMagpieSkills = (editor, path) => {
	registerImageSkill(editor, path);
	registerVideoSkill(editor, path);
};
// src/index.ts
const plugin = {
	id: SERVER_ID,
	setup: (ctx) => setupPlugin(ctx)
};
const loadGatewayInventory = async (connection, presentation, reprice = false, fastModelIDs) => {
	const { baseURL, token, agentID } = connection;
	await connection.ensure();
	const rows = await fetchModels(baseURL, token, agentID);
	const catalog = await loadCatalogCache(reprice);
	return buildInventory(rows, baseURL, {
		apiKey: token,
		agentID,
		catalog: catalog.data,
		fastModelIDs: connection.remote ? void 0 : fastModelIDs ?? await loadFastModelIDs(),
		presentation
	});
};
const setupPlugin = async (ctx) => {
	if (!ctx.provider) throw new Error("Magpie 插件需要 OpenCode V2 provider.transform。");
	const gatewayOptions = parseGatewayOptions(ctx.options);
	const gateways = await Promise.all((gatewayOptions ?? [ctx.options]).map(async (options) => {
		const presentation = parsePresentation(options);
		const connection = await resolveConnection(options);
		return {
			presentation,
			connection,
			apiURL: new URL(connection.baseURL)
		};
	}));
	const multi = gateways.length > 1;
	const sharedFastModelIDs = gateways.some((g) => !g.connection.remote) ? await loadFastModelIDs() : void 0;
	const warn = (message, error, baseURL) => {
		console.warn(baseURL ? `[magpie] ${baseURL} ${message}` : `[magpie] ${message}`, error instanceof Error ? error.message : String(error));
	};
	const discover = async (previous, strict = false) => Promise.all(gateways.map(async ({ connection, presentation }, index) => {
		const last = previous?.[index];
		try {
			return await loadGatewayInventory(connection, presentation, last && hasUnpricedModel(last), sharedFastModelIDs);
		} catch (error) {
			if (!previous && !multi || strict) throw error;
			warn(previous ? "模型刷新失败，保留上次目录：" : "模型发现失败，将在下一轮重试：", error, multi ? connection.baseURL : void 0);
			return last ?? [];
		}
	}));
	const merge = (inventories) => {
		const providers = /* @__PURE__ */ new Map();
		inventories.forEach((inventory, index) => {
			for (const { info, models } of inventory) {
				const merged = providers.get(info.id) ?? {
					info,
					models: /* @__PURE__ */ new Map()
				};
				merged.info = info;
				for (const model of models) merged.models.set(model.id, {
					model: multi ? {
						...model,
						headers: info.headers
					} : model,
					gatewayIndex: index
				});
				providers.set(info.id, merged);
			}
		});
		return providers;
	};
	const { track, cleanup } = createTrackedSetup();
	let disposed = false;
	let refreshing = false;
	let inventories = [];
	let lastRefresh = null;
	let providers = merge(inventories);
	let refresh = async () => {};
	const state = {
		gateways: gateways.map(({ connection, apiURL }) => ({
			connection,
			apiURL
		})),
		getInventories: () => inventories,
		getLastRefresh: () => lastRefresh,
		isRefreshing: () => refreshing,
		refreshNow: () => refresh()
	};
	if (ctx.rpc) try {
		await track(ctx.rpc.register(rpcDefinition, { run: async (input) => {
			const arg = input?.arg;
			return await runMagpieAction(state, typeof arg === "string" ? arg : "");
		} }));
	} catch (error) {
		await cleanup();
		throw error;
	}
	try {
		inventories = await discover();
		lastRefresh = Date.now();
		providers = merge(inventories);
		await track(ctx.provider.transform((editor) => {
			providers.forEach(({ info, models }) => {
				editor.add({
					info,
					models: Array.from(models.values(), ({ model }) => model)
				});
			});
		}));
		for (const name of [
			"context",
			"compaction",
			"generate",
			"title"
		]) await track(ctx.session.hook(name, normalizeOpenAICallIDs));
		if (ctx.tool && ctx.skill) {
			const connections = gateways.map(({ connection }) => connection);
			await track(ctx.tool.transform((editor) => registerMagpieTools(editor, connections)));
			await track(ctx.skill.transform((editor) => registerMagpieSkills(editor, fileURLToPath(new URL("./", import.meta.url)))));
		}
		await track(ctx.session.hook("http.request", async (event) => {
			const gatewayIndex = multi ? providers.get(event.model.providerID)?.models.get(event.model.id)?.gatewayIndex : 0;
			if (gatewayIndex === void 0) return;
			const { apiURL, connection } = gateways[gatewayIndex];
			const url = new URL(event.request.url);
			if (url.origin !== apiURL.origin || !url.pathname.startsWith(`${apiURL.pathname.replace(/\/$/, "")}/`)) return;
			await connection.ensure();
			event.request.headers.set("X-Magpie-Session", event.sessionID);
			if (!multi) event.request.headers.set("X-Magpie-Agent", connection.agentID ?? "opencode");
		}));
		await reloadProviderCatalog(ctx);
	} catch (error) {
		await cleanup();
		throw error;
	}
	const apply = async (next) => {
		if (disposed) return;
		const previous = providers;
		providers = merge(next);
		try {
			await reloadProviderCatalog(ctx);
			inventories = next;
			lastRefresh = Date.now();
		} catch (error) {
			providers = previous;
			throw error;
		}
	};
	refresh = async () => {
		if (disposed || refreshing) return;
		refreshing = true;
		try {
			await apply(await discover(inventories, !multi));
		} catch (error) {
			warn("模型刷新失败，保留上次目录：", error);
			throw error;
		} finally {
			refreshing = false;
		}
	};
	const timer = setInterval(() => {
		refresh().catch(() => {});
	}, 3e4);
	timer.unref();
	return async () => {
		disposed = true;
		clearInterval(timer);
		await cleanup();
	};
};
export { plugin as default, setupPlugin };
