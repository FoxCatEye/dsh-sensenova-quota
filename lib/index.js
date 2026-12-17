import {
  apply as quotaApply,
  name as quotaHostName,
  inject as quotaHostInject,
  CONFIG_DEFAULTS,
} from "dsh-connect-sensenova-token-plan";

/**
 * dsh-sensenova-quota — 侧栏商汤积分池额度
 *
 * 适配层：把 dsh-connect-sensenova-token-plan 的「登录 + 额度取数」原样复用，
 * 但砍掉它的模型接入半边（那半边是 pi-ai 重依赖，且用户已有自己的 st provider）。
 *
 * 做法：原插件的 apply(ctx, config, deps) 里，模型适配器 / 小熊猫适配器 / dsh-tools
 * 都是**懒加载**且通过 deps 接缝注入（作者为测试保留的「The real Loader passes nothing」）。
 * 我们在这里传入 stub，使 pi-ai 与 @deepseek-ai/dsh-tools 永远不会被 import；
 * 同时配置 registerProvider:false 双保险（provider 注册开关默认也关）。
 *
 * 原插件的额度路由、OAuth 登录、token 续期、snapshot 聚合全部原样保留。
 * 客户端侧栏卡片见 lib/client.js，登录入口复用原插件的 settings.section。
 */
export const name = "dsh-sensenova-quota";

// 原插件宿主 inject = ["webServer"]（见其 llm-models.js `inject = ["webServer"]`）。
// 我们的薄包装同样只需要 webServer 一个服务，其余（credentials 等）经 ctx.get 可选读取。
export const inject = ["webServer"];

// 模型适配器 stub：绝不 import pi-ai / dsh-llm-pi-ai / dsh-llm。
// 返回空模块即可——只要 registerProvider 为 false，这些工厂永远不会被消费。
const stubModule = Object.freeze({});
const stubLoader = async () => stubModule;

export function apply(ctx, config = {}, deps = {}) {
  // 强制关闭模型接入（用户自己的 st provider 已在 cordis.patch.yml 配置）。
  const adaptedConfig = {
    ...config,
    registerProvider: false,
  };
  const adaptedDeps = {
    ...deps,
    loadAdapterModule: deps.loadAdapterModule ?? stubLoader,
    loadRaccoonAdapterModule: deps.loadRaccoonAdapterModule ?? stubLoader,
    loadToolsModule: deps.loadToolsModule ?? stubLoader,
  };
  return quotaApply(ctx, adaptedConfig, adaptedDeps);
}

export { quotaHostName, quotaHostInject, CONFIG_DEFAULTS };
