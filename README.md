# dsh-sensenova-quota

**在 DSH 左侧栏显示商汤（SenseNova）Token Plan 的积分池额度。**

Show SenseNova Token Plan credit pools in the DSH sidebar.

---

## 它解决什么问题 / Why

商汤 Token Plan 的额度信息只躺在网页控制台里：通用积分池、Flash-Lite 专属积分池、5 小时滚动窗口、每周额度、返赠积分余额与到期时间。想看一眼剩余额度，得切浏览器、开控制台、登录、等页面加载。

这个插件把同样的数字搬到 DSH 左侧栏，一眼可见；登录也在侧栏里完成，不需要跳浏览器。

The quota numbers live in a browser console that you have to open, log into, and wait for. This plugin puts the same numbers in the DSH sidebar, and lets you sign in from there.

## 功能 / Features

- **每个积分池一张卡**：周额度总额、5 小时滚动窗口、每周额度窗口、返赠积分余额与到期日
- **剩余百分比**：进度条与数字都是**剩余**额度，条越短越危险（≤30% 黄、≤10% 红）
- **可折叠**：点击标题栏收起/展开，折叠时显示最紧张的积分池摘要（`通用积分池 · 剩余 52.7%`），折叠状态记住不丢
- **侧栏内登录**：填商汤控制台账号密码即可，登录一次后自动续期，不用反复登
- **每 30 秒刷新**

## 截图 / Screenshot

![商汤积分池侧栏卡片：通用积分池与 Flash-Lite 积分池，含 5h 窗口与周额度进度条](assets/quota-panel.png)

侧栏卡片形态与商汤控制台的对应关系：

| 商汤控制台 | 插件卡片 |
|---|---|
| 通用积分池 665,081 / 1,200,000 | 大数字：周额度剩余积分 |
| 5h 窗口 63,198 / 120,000（52.7%） | 5h 窗口进度条：剩余 47.3% · 56,802 |
| 周额度 1,200,000 | 周额度进度条 |
| 活动固定积分 0 | 返赠积分行（余额 · 到期） |
| 下次重置 12-17 16:45 | 重置 16:45 |

## 安装 / Install

**从 GitHub Release：**

```sh
dsh plugin --profile web add -w "https://github.com/FoxCatEye/dsh-sensenova-quota/releases/latest/download/dsh-sensenova-quota.tgz"
```

**从 npm：暂未发布。**

```sh
# 尚未发布到 npm，此命令暂时不可用
dsh plugin --profile web add dsh-sensenova-quota
```

安装后左侧栏即出现卡片，点击标题栏旁的账号区域填入商汤控制台账号密码即可。

## 登录 / Sign in

用**商汤控制台**（`platform.sensenova.cn`）的账号密码，不是 API Key。

插件复用 `dsh-connect-sensenova-token-plan` 的 OAuth 流程（密码 JWE 密封 + PKCE → `signin.sensecore.cn/oauth2/token`），拿到的 token 存在你的 profile 里并自动续期。

## 配置 / Configuration

在 profile 的 `cordis.patch.yml` 里（可选）：

```yaml
- id: dsh-sensenova-quota
  name: dsh-sensenova-quota
  config:
    consoleBase: https://platform.sensenova.cn
    pollSeconds: 30
```

其余配置项沿用上游默认：`apiBase`、`cacheSeconds`、`trendHours`、`admittedHosts` 等。

## 与上游的关系 / Relationship to the upstream plugin

`dsh-connect-sensenova-token-plan` 把「登录 + 额度取数」和「模型接入」捆在同一个包里，模型接入那半边是 pi-ai 重依赖（`@earendil-works/pi-ai` + `@deepseek-ai/dsh-llm-pi-ai`）。

本插件是它的**适配版本**：

| | 上游原版 | 本插件 |
|---|---|---|
| 位置 | Plugins 页配置卡（`plugins.bundle.config` 槽） | **左侧栏** |
| 模型接入 | 注册 `sensenova-token-plan` provider | **强制关闭** |
| 依赖 | pi-ai / dsh-llm-pi-ai / dsh-tools | **无**（懒加载 stub，pi-ai 永不被 import） |

实现方式是**薄包装**：宿主侧 import 上游的 `apply(ctx, config, deps)`，利用它自带的 `deps.loadAdapterModule` / `deps.loadRaccoonAdapterModule` / `deps.loadToolsModule` 注入接缝传入 stub。上游的 OAuth 登录、token 续期、snapshot 聚合全部原样复用，上游代码**零改动**。

上游的模型适配器是懒加载的，且 `registerProvider` 默认为 `false`——两者叠加，pi-ai 在本插件下永远不会被加载。

## 更新说明 / Changelog

### v0.1.1（2026-12-28）

- **修复**：登录态失效时，卡片改为显示「未登录」和登录表单，不再只显示「暂无积分池数据」；额度取数失败会显示具体原因。
- **新增**：记住历史登录账号，登录表单里点一下即可自动填入账号和密码（保存在本机，最多 8 个，可删除）。

完整历史见 [CHANGELOG.md](CHANGELOG.md)。

## 隐私 / Privacy

账号密码只发往 `signin.sensecore.cn`（商汤自己的认证端点），用于换取 token；token 存在你的 DSH profile 里。额度数据只发往 `platform.sensenova.cn`（商汤控制台）。插件不经过任何第三方服务器。

## License

MIT
