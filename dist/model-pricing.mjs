// src/model-pricing.ts
const MODEL_PRICING_ALIASES = {
	"claude-opus-4-6": "claude-opus-4.6",
	"claude-opus-4-7": "claude-opus-4.7",
	"claude-opus-4-8": "claude-opus-4.8",
	"claude-opus-5-5": "claude-opus-5.5",
	"claude-opus-4.6-1m": "claude-opus-4.6",
	"claude-opus-4.7-1m": "claude-opus-4.7",
	"claude-opus-4.8-1m": "claude-opus-4.8",
	"claude-opus-5.5-1m": "claude-opus-5.5",
	"claude-sonnet-4-6": "claude-sonnet-4.6",
	"claude-sonnet-4.6-1m": "claude-sonnet-4.6",
	"claude-sonnet-5-1m": "claude-sonnet-5",
	"deepseek-v3-2": "deepseek-v3.2",
	"deepseek-v3-2-volc-ioa": "deepseek-v3.2",
	"deepseek-v4-flash-external": "deepseek-v4-flash",
	"deepseek-v4-flash-official": "deepseek-v4-flash",
	"deepseek-v4-flash-ioa": "deepseek-v4-flash",
	"deepseek-v4-flash-0731": "deepseek-v4-flash",
	"deepseek-v4.1-flash": "deepseek-v4-flash",
	"deepseek-v4-flash-vision-exp": "deepseek-v4-flash",
	"deepseek-v4-pro-external": "deepseek-v4-pro",
	"deepseek-v4-pro-official": "deepseek-v4-pro",
	"deepseek-v4-pro-ioa": "deepseek-v4-pro",
	"gemini-3-1-pro": "gemini-3.1-pro",
	"gemini-3-5-flash": "gemini-3.5-flash",
	"glm-5-1": "glm-5.1",
	"glm-5-2-internal": "glm-5.2",
	"glm-5-3-internal": "glm-5.3",
	"glm-5-3-flash-internal": "glm-5.3-flash",
	"glm-5.1-external": "glm-5.1",
	"glm-5.2-external": "glm-5.2",
	"glm-5-1-ioa": "glm-5.1",
	"glm-5-2-ioa": "glm-5.2",
	"glm-5.0-ioa": "glm-5.0",
	"glm-4.6-ioa": "glm-4.6",
	"glm-4.6v-ioa": "glm-4.6v",
	"glm-4.7-ioa": "glm-4.7",
	"glm-5-fp8-ioa": "glm-5-fp8",
	"glm-5v-turbo-ioa": "glm-5v-turbo",
	"glm-5-turbo-external": "glm-5-turbo",
	"glm-5v-turbo": "glm-5v-turbo",
	"gpt-5-4": "gpt-5.4",
	"gpt-5-4-mini": "gpt-5.4-mini",
	"gpt-5-4-nano": "gpt-5.4-nano",
	"gpt-5-5": "gpt-5.5",
	"gpt-5-6-sol": "gpt-5.6-sol",
	"gpt-5-6-terra": "gpt-5.6-terra",
	"gpt-5-6-luna": "gpt-5.6-luna",
	"gpt-6-1-sol": "gpt-6.1-sol",
	"hy3-ioa": "hy-3",
	hy3: "hy-3",
	"hy-4-preview": "hy4-preview",
	"kimi-k2.6-external": "kimi-k2.6",
	"kimi-k2.6-ioa": "kimi-k2.6",
	"minimax-m2.5-ioa": "minimax-m2.5",
	"minimax-m2.7-ioa": "minimax-m2.7",
	"minimax-m3-external": "minimax-m3",
	"cursor-grok-4.5": "grok-4.5",
	"cursor-grok-4.7": "grok-4.7"
};
const PROVIDER_MODEL_SUFFIXES = [
	"-external",
	"-internal",
	"-ioa",
	"-official"
];
const CAPABILITY_SUFFIXES = ["-fast"];
const CONTEXT_SUFFIX_REGEX = /-(\d+)(k|m)$/i;
const stripContextSuffixes = (key) => key.replace(CONTEXT_SUFFIX_REGEX, "");
/**
* Cursor 的 `cursor` provider 价格由其自身账单反解得到，不是厂商 list price。
*
* Cursor 对缓存读取另有加价（Opus 实测 $0.75/M，Anthropic list 为 $0.50/M），
* 而缓存读取又占实际 token 量的 95% 以上；沿用 list price 会系统性少算。
* 这些数字是对 7.5k 条 Cursor usage event 做非负最小二乘拟合的结果，
* 复算当月账单为实际值的 99%（沿用 list price 时只有 49%）。
* 缓存读写一律取拟合值；Anthropic 系的 input/output 保留 list price，
* 因为绝大多数 prompt 都走缓存，拟合无法把 output 与 cache_write 分开。
*/
const MODEL_PRICINGS = {
	"claude-haiku-4.5": {
		default: {
			input: 1,
			output: 5
		},
		providers: { cursor: {
			input: 1,
			output: 5.25,
			cache: {
				read: .35,
				write: 1.5
			}
		} }
	},
	"claude-sonnet-4.6": {
		default: {
			input: 3,
			output: 15
		},
		providers: {
			boxai: {
				input: 3,
				output: 15,
				cache: {
					read: .3,
					write: 3.75
				}
			},
			cursor: {
				input: 3,
				output: 15.25,
				cache: {
					read: .55,
					write: 4
				}
			}
		}
	},
	"claude-sonnet-5": {
		default: {
			input: 3,
			output: 15
		},
		providers: { cursor: {
			input: 3,
			output: 15,
			cache: {
				read: .45,
				write: 2.75
			}
		} }
	},
	"claude-sonnet-5.5": { default: {
		input: 3,
		output: 15
	} },
	"claude-opus-4.5": { default: {
		input: 5,
		output: 25,
		cache: {
			read: .5,
			write: 6.25
		}
	} },
	"claude-opus-4.6": {
		default: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		},
		providers: {
			boxai: {
				input: 5,
				output: 25,
				cache: {
					read: .5,
					write: 6.25
				}
			},
			cursor: {
				input: 5,
				output: 25,
				cache: {
					read: .75,
					write: 6.5
				}
			}
		}
	},
	"claude-opus-4.7": {
		default: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		},
		providers: { boxai: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		} }
	},
	"claude-opus-4.8": {
		default: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		},
		providers: {
			boxai: {
				input: 5,
				output: 25,
				cache: {
					read: .5,
					write: 6.25
				}
			},
			cursor: {
				input: 5,
				output: 25,
				cache: {
					read: .77,
					write: 6.59
				}
			}
		}
	},
	"claude-opus-5": {
		default: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		},
		providers: { cursor: {
			input: 5,
			output: 25,
			cache: {
				read: .75,
				write: 6.5
			}
		} }
	},
	"claude-opus-5.5": {
		default: {
			input: 5,
			output: 25,
			cache: {
				read: .5,
				write: 6.25
			}
		},
		providers: { cursor: {
			input: 5,
			output: 25,
			cache: {
				read: .75,
				write: 6.5
			}
		} }
	},
	"composer-2.5": {
		default: {
			input: 3,
			output: 15
		},
		providers: { cursor: {
			input: .66,
			output: 4.5,
			cache: { read: .42 }
		} }
	},
	"composer-2.5-fast": {
		default: {
			input: 3,
			output: 15
		},
		providers: { cursor: {
			input: 2.73,
			output: 13.23,
			cache: { read: .76 }
		} }
	},
	"deepseek-v3.2": { default: {
		input: .29,
		output: .43
	} },
	"deepseek-v4-flash": { default: {
		input: .429,
		output: 1.286,
		cache: { read: .014 }
	} },
	"deepseek-v4-pro": { default: {
		input: 1.286,
		output: 3.857,
		cache: { read: .043 }
	} },
	"gemini-3.1-pro": { default: {
		input: 2,
		output: 12
	} },
	"gemini-3.5-flash": {
		default: {
			input: 1.55,
			output: 9.45
		},
		providers: { boxai: {
			input: .15,
			output: .6
		} }
	},
	"gemini-3.6-flash": {
		default: {
			input: 1.5,
			output: 7.5
		},
		providers: { cursor: {
			input: 1.75,
			output: 7.75,
			cache: { read: .4 }
		} }
	},
	"gemini-3.8-flash": {
		default: {
			input: .75,
			output: 3.5,
			cache: { read: .075 }
		},
		providers: { cursor: {
			input: .75,
			output: 3.5,
			cache: { read: .075 }
		} }
	},
	"gemini-4-argon": {
		default: {
			input: 2,
			output: 10,
			cache: { read: .1 }
		},
		providers: { cursor: {
			input: 2,
			output: 10,
			cache: { read: .1 }
		} }
	},
	"gemini-2.5-pro": { default: {
		input: 0,
		output: 0
	} },
	"glm-4.6": { default: {
		input: 0,
		output: 0
	} },
	"glm-4.6v": { default: {
		input: 0,
		output: 0
	} },
	"glm-4.7": { default: {
		input: 0,
		output: 0
	} },
	"glm-5.0": { default: {
		input: 0,
		output: 0
	} },
	"glm-5-fp8": { default: {
		input: 1,
		output: 3.2
	} },
	"glm-5.1": {
		default: {
			input: 1.4,
			output: 4.4
		},
		providers: {
			astra: {
				input: 1,
				output: 3.2
			},
			boxai: {
				input: 1.4,
				output: 4.4,
				cache: { read: .26 }
			},
			kalm: {
				input: 1,
				output: 3.2
			}
		}
	},
	"glm-5.2": {
		default: {
			input: 1.4,
			output: 4.4
		},
		providers: {
			astra: {
				input: 1,
				output: 3.2
			},
			boxai: {
				input: 1.4,
				output: 4.4,
				cache: { read: .26 }
			},
			kalm: {
				input: 1,
				output: 3.2
			}
		}
	},
	"glm-5.3": {
		default: {
			input: 1.4,
			output: 4.4,
			cache: { read: .26 }
		},
		providers: {
			astra: {
				input: 0,
				output: 0
			},
			kalm: {
				input: 0,
				output: 0
			},
			imate: {
				input: 0,
				output: 0
			}
		}
	},
	"glm-5.3-flash": {
		default: {
			input: .15,
			output: .5,
			cache: { read: .03 }
		},
		providers: {
			astra: {
				input: 0,
				output: 0
			},
			kalm: {
				input: 0,
				output: 0
			},
			imate: {
				input: 0,
				output: 0
			}
		}
	},
	"glm-5.3-flashx": { default: {
		input: .37,
		output: 1.25,
		cache: { read: .075 }
	} },
	apex_glm5d3_w4a8_p800: {
		default: {
			input: 1.4,
			output: 4.4,
			cache: { read: .26 }
		},
		providers: { astra: {
			input: 0,
			output: 0
		} }
	},
	"glm-5-turbo": { default: {
		input: 1.2,
		output: 4,
		cache: { read: .24 }
	} },
	"glm-5v-turbo": { default: {
		input: 1.2,
		output: 4,
		cache: { read: .24 }
	} },
	"grok-4.5": {
		default: {
			input: 3,
			output: 15
		},
		providers: { cursor: {
			input: 1.53,
			output: 6.88,
			cache: { read: .249 }
		} }
	},
	"grok-4.5-fast": {
		default: {
			input: 3,
			output: 15
		},
		providers: { cursor: {
			input: 2.62,
			output: 14.45,
			cache: { read: .588 }
		} }
	},
	"grok-4.7": {
		default: {
			input: 2,
			output: 6,
			cache: { read: .5 }
		},
		providers: { cursor: {
			input: 2,
			output: 6,
			cache: { read: .5 }
		} }
	},
	"grok-4.7-fast": {
		default: {
			input: 4,
			output: 12,
			cache: { read: 1 }
		},
		providers: { cursor: {
			input: 4,
			output: 12,
			cache: { read: 1 }
		} }
	},
	"gpt-5.6-sol": {
		default: {
			input: 4,
			output: 20,
			cache: {
				read: .4,
				write: 5
			}
		},
		providers: { cursor: {
			input: 5,
			output: 29.07,
			cache: {
				read: .735,
				write: 6.4
			}
		} }
	},
	"gpt-5.6-sol-fast": { default: {
		input: 8,
		output: 40,
		cache: {
			read: .8,
			write: 10
		}
	} },
	"gpt-5.6-terra": {
		default: {
			input: 2,
			output: 12,
			cache: {
				read: .2,
				write: 2.5
			}
		},
		providers: { cursor: {
			input: 2.5,
			output: 15.25,
			cache: {
				read: .5,
				write: 3.375
			}
		} }
	},
	"gpt-5.6-terra-fast": { default: {
		input: 4,
		output: 24,
		cache: {
			read: .4,
			write: 5
		}
	} },
	"gpt-5.6-luna": { default: {
		input: .2,
		output: 1.2,
		cache: {
			read: .02,
			write: .25
		}
	} },
	"gpt-5.6-luna-fast": { default: {
		input: .4,
		output: 2.4,
		cache: {
			read: .04,
			write: .5
		}
	} },
	"gpt-6-astra": { default: {
		input: 10,
		output: 50,
		cache: {
			read: 1,
			write: 12.5
		},
		tiers: [{
			input: 20,
			output: 75,
			cache: {
				read: 2,
				write: 25
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6-astra-fast": { default: {
		input: 20,
		output: 100,
		cache: {
			read: 2,
			write: 25
		},
		tiers: [{
			input: 40,
			output: 150,
			cache: {
				read: 4,
				write: 50
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6-sol": { default: {
		input: 2,
		output: 10,
		cache: {
			read: .2,
			write: 2.5
		},
		tiers: [{
			input: 4,
			output: 15,
			cache: {
				read: .4,
				write: 5
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6-sol-fast": { default: {
		input: 4,
		output: 20,
		cache: {
			read: .4,
			write: 5
		},
		tiers: [{
			input: 8,
			output: 30,
			cache: {
				read: .8,
				write: 10
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6-luna": { default: {
		input: .1,
		output: .5,
		cache: {
			read: .01,
			write: .125
		},
		tiers: [{
			input: .2,
			output: .75,
			cache: {
				read: .02,
				write: .25
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6-luna-fast": { default: {
		input: .2,
		output: 1,
		cache: {
			read: .02,
			write: .25
		},
		tiers: [{
			input: .4,
			output: 1.5,
			cache: {
				read: .04,
				write: .5
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6.1-sol": { default: {
		input: 2,
		output: 10,
		cache: {
			read: .1,
			write: 2.5
		},
		tiers: [{
			input: 4,
			output: 15,
			cache: {
				read: .2,
				write: 5
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-6.1-sol-fast": { default: {
		input: 4,
		output: 20,
		cache: {
			read: .2,
			write: 5
		},
		tiers: [{
			input: 8,
			output: 30,
			cache: {
				read: .4,
				write: 10
			},
			tier: {
				type: "context",
				size: 272e3
			}
		}]
	} },
	"gpt-5.5": {
		default: {
			input: 5,
			output: 30,
			cache: { read: .5 }
		},
		providers: { cursor: {
			input: 3.61,
			output: 13.82,
			cache: { read: .795 }
		} }
	},
	"gpt-5.5-fast": { default: {
		input: 12.5,
		output: 75,
		cache: { read: 1.25 }
	} },
	"gpt-5.4": { default: {
		input: 2.5,
		output: 15,
		cache: { read: .25 }
	} },
	"gpt-5.4-fast": { default: {
		input: 5,
		output: 30,
		cache: { read: .5 }
	} },
	"gpt-5.4-mini": { default: {
		input: .75,
		output: 4.5,
		cache: { read: .075 }
	} },
	"gpt-5.4-nano": { default: {
		input: .2,
		output: 1.25
	} },
	"gpt-5.3-codex": { default: {
		input: 0,
		output: 0
	} },
	"gpt-5.1-codex": { default: {
		input: 0,
		output: 0
	} },
	"gpt-5.1-codex-mini": { default: {
		input: 0,
		output: 0
	} },
	"hy-3": { default: {
		input: .5,
		output: 2
	} },
	"kimi-k2.5": { default: {
		input: .6,
		output: 3
	} },
	"kimi-k2-thinking": { default: {
		input: 0,
		output: 0
	} },
	"kimi-k2.6": {
		default: {
			input: .6,
			output: 3
		},
		providers: { boxai: {
			input: 2,
			output: 8
		} }
	},
	"kimi-k2.7": { default: {
		input: .95,
		output: 4
	} },
	"kimi-k3": { default: {
		input: 3,
		output: 15,
		cache: { read: .3 }
	} },
	"kimi-k2.8-preview": { default: {
		input: 1,
		output: 4,
		cache: { read: .25 }
	} },
	"minimax-m2.5": { default: {
		input: .3,
		output: 1.2
	} },
	"minimax-m2.7": { default: {
		input: .3,
		output: 1.2
	} },
	"minimax-m3": {
		default: {
			input: .6,
			output: 2.4,
			cache: { read: .12 }
		},
		providers: { astra: {
			input: .3,
			output: 1.2
		} }
	},
	"deepseek-v4-pro-0813": { default: {
		input: 0,
		output: 0
	} },
	"hy4-preview": {
		default: {
			input: .834,
			output: 2.501,
			cache: { read: .042 }
		},
		providers: {
			astra: {
				input: 0,
				output: 0
			},
			kalm: {
				input: 0,
				output: 0
			},
			imate: {
				input: 0,
				output: 0
			}
		}
	},
	"qwen3.8-27b": { default: {
		input: 0,
		output: 0
	} },
	"qwen3.8-flash-next": { default: {
		input: 0,
		output: 0
	} },
	"MiMo-V2.6-Flash-RL-astra": { default: {
		input: .14,
		output: .28,
		cache: { read: .0028 }
	} },
	"MiMo-V2.6-Pro-RL-astra": { default: {
		input: .435,
		output: .87,
		cache: { read: .0036 }
	} }
};
const clonePricing = (pricing) => ({
	input: pricing.input,
	output: pricing.output,
	...pricing.cache ? { cache: { ...pricing.cache } } : {},
	...pricing.tiers ? { tiers: pricing.tiers.map((entry) => ({
		...clonePricing(entry),
		tier: { ...entry.tier }
	})) } : {}
});
const stripProviderSuffixes = (key) => {
	const suffix = PROVIDER_MODEL_SUFFIXES.find((candidate) => key.endsWith(candidate));
	return suffix ? stripProviderSuffixes(key.slice(0, -suffix.length)) : key;
};
const normalizeVersionSeparators = (key) => key.replace(/^([a-z]+(?:-[a-z]+)*)-(\d+)-(\d+)(?=-|$)/, "$1-$2.$3");
/** Peel a trailing capability suffix so the base can be normalized on its own. */
const splitCapabilitySuffix = (key) => {
	const suffix = CAPABILITY_SUFFIXES.find((candidate) => key.endsWith(candidate));
	return suffix ? {
		base: key.slice(0, -suffix.length),
		capability: suffix
	} : {
		base: key,
		capability: ""
	};
};
const normalizeModelPricingKey = (key) => {
	const withoutProviderSuffixes = stripProviderSuffixes(key);
	const withoutContext = stripContextSuffixes(withoutProviderSuffixes);
	const normalizedVersion = normalizeVersionSeparators(withoutContext);
	return MODEL_PRICING_ALIASES[key] ?? MODEL_PRICING_ALIASES[withoutProviderSuffixes] ?? MODEL_PRICING_ALIASES[withoutContext] ?? MODEL_PRICING_ALIASES[normalizedVersion] ?? normalizedVersion;
};
const parseVersionedModelKey = (key) => {
	const match = /^([a-z]+(?:-[a-z]+)*)-(\d+)(?:\.(\d+))?(?:-.+)?$/.exec(key);
	if (!match) return void 0;
	return {
		key,
		family: match[1],
		isFast: key.endsWith("-fast"),
		major: Number(match[2]),
		minor: Number(match[3] ?? 0)
	};
};
const compareModelVersions = (left, right) => left.major === right.major ? left.minor - right.minor : left.major - right.major;
const getFallbackPriority = (candidate) => candidate.key.includes("-sol") ? 1 : 0;
const findVersionFallbackKey = (key) => {
	const requested = parseVersionedModelKey(key);
	if (!requested) return void 0;
	return Object.keys(MODEL_PRICINGS).map(parseVersionedModelKey).filter((candidate) => candidate !== void 0 && candidate.family === requested.family && candidate.isFast === requested.isFast && candidate.major === requested.major && compareModelVersions(candidate, requested) <= 0).sort((left, right) => compareModelVersions(right, left) || getFallbackPriority(right) - getFallbackPriority(left) || left.key.localeCompare(right.key))[0]?.key;
};
/**
* 将 Provider 特有模型 ID 归一化为共享价格 key。
*
* 优先级：精确 key → 显式别名 → 去 Provider 后缀 → 同家族同主版本的最近已知版本。
* 未知 SKU 不会跨主版本猜测价格。
*
* 能力后缀（`-fast`）先摘掉再归一化基础 key，否则 `<base>-<context>-fast`
* 里的 context 位于中间，既剥不掉也命不中别名，整个 SKU 会拿不到价格。
*/
const resolveModelPricingKey = (key) => {
	if (MODEL_PRICINGS[key]) return key;
	const { base, capability } = splitCapabilitySuffix(key);
	const normalizedBase = normalizeModelPricingKey(base);
	const candidates = capability ? [`${normalizedBase}${capability}`, normalizedBase] : [normalizedBase];
	for (const candidate of candidates) {
		if (MODEL_PRICINGS[candidate]) return candidate;
		const versionFallback = findVersionFallbackKey(candidate);
		if (versionFallback) return versionFallback;
	}
};
/**
* 获取模型的统一价格；未知模型返回 undefined，调用方保留自己的 fallback。
*/
const getModelPricing = (key, provider) => {
	const resolvedKey = resolveModelPricingKey(key);
	const entry = resolvedKey ? MODEL_PRICINGS[resolvedKey] : void 0;
	const pricing = provider ? entry?.providers?.[provider] ?? entry?.default : entry?.default;
	return pricing ? clonePricing(pricing) : void 0;
};
/** 获取模型价格；用于内置模型表，缺失价格属于注册表错误。 */
const getRequiredModelPricing = (key, provider) => {
	const pricing = getModelPricing(key, provider);
	if (pricing) return pricing;
	throw new Error(`Missing shared pricing for model: ${key}`);
};
/** 获取已注册的规范模型默认价格，返回副本以避免外部修改共享注册表。 */
const getAllModelPricings = () => Object.fromEntries(Object.entries(MODEL_PRICINGS).map(([key, entry]) => [key, clonePricing(entry.default)]));
export { getAllModelPricings, getModelPricing, getRequiredModelPricing, resolveModelPricingKey };
