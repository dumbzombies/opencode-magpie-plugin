/**
 * Model pricing utilities
 *
 * 模型价格统一以美元 / 百万 tokens 表示。Provider 使用的模型 key 可能不同，
 * 调用 getModelPricing 时会先归一化到规范 key，避免同一模型在多个插件中维护多份价格。
 */
export interface ModelPricing {
  input: number;
  output: number;
  cache?: {
    read?: number;
    write?: number;
  };
  tiers?: (Omit<ModelPricing, 'tiers'> & {
    tier: {
      type: 'context';
      size: number;
    };
  })[];
}
export type ModelPricingProvider = 'astra' | 'boxai' | 'codebuddy' | 'cursor' | 'imate' | 'kalm';
/**
 * 将 Provider 特有模型 ID 归一化为共享价格 key。
 *
 * 优先级：精确 key → 显式别名 → 去 Provider 后缀 → 同家族同主版本的最近已知版本。
 * 未知 SKU 不会跨主版本猜测价格。
 *
 * 能力后缀（`-fast`）先摘掉再归一化基础 key，否则 `<base>-<context>-fast`
 * 里的 context 位于中间，既剥不掉也命不中别名，整个 SKU 会拿不到价格。
 */
export declare const resolveModelPricingKey: (key: string) => string | undefined;
/**
 * 获取模型的统一价格；未知模型返回 undefined，调用方保留自己的 fallback。
 */
export declare const getModelPricing: (key: string, provider?: ModelPricingProvider) => ModelPricing | undefined;
/** 获取模型价格；用于内置模型表，缺失价格属于注册表错误。 */
export declare const getRequiredModelPricing: (key: string, provider?: ModelPricingProvider) => ModelPricing;
/** 获取已注册的规范模型默认价格，返回副本以避免外部修改共享注册表。 */
export declare const getAllModelPricings: () => Readonly<Record<string, ModelPricing>>;