# 源码优化记录

本文件记录本轮在公开树上完成的优化项、验证命令和仍未在本机验证的边界。所有改动都可以用下文的命令复现；APK 构建与真机行为需要 Android SDK、JDK 17 和实际设备。

## 已完成

| 项 | 变更 | 证据 |
| --- | --- | --- |
| 备份隐私 | 14 个数据库及其 `-wal`/`-shm`、AsyncStorage 的 `RKStorage` 全部加入两份备份规则；12 个用户媒体/工具目录从 `files/` 备份排除；`SecureStore` 继续排除 | `backup-rules-cover-all-databases`、`backup-rules-cover-user-files` |
| 模型端点 | 新增 `src/ai/networkEndpointPolicy.ts`；模型 HTTP 走 `modelFetch`，并在 `index.ts` 安装进程级 fetch guard，覆盖 headless/旧模块的 `/chat/completions`、`/embeddings` 等调用；只允许 HTTPS 或回环/私有网段 HTTP | `network-endpoint-policy-eval` 20 项；`connection-test-error-eval` 23 项 |
| 字体包体 | `Xiaolai-Regular.ttf` 22.2 MB → `Xiaolai-Subset.ttf` 3.0 MB；GB2312 + Latin + 仓库文本字符，缺失字符由系统字体回退。`expo export` 全量资产 53.4 MB → 34.3 MB（−19.1 MB） | `scripts/subset-font.py` 报告 `missingCharacters: 0`；`bundled-font-is-subset` |
| ABI 包体 | Gradle 开启四 ABI splits，关闭 universal APK | `abi-splits-enabled` |
| Release 签名 | 移除 release 的 debug 回退；新增本地 keystore 属性与 `verifyReleaseSigning`，缺失时直接失败 | `release-signing-not-debug`；`npm run postinstall` 通过 |
| 依赖契约 | 新增 `assert-patched-dependencies.mjs`，postinstall 先校验 8 个被修补依赖，再打补丁 | `npm run verify:deps` 8/8 |
| Node/锁文件 | 新增 `.nvmrc`（22）、`engines`；删除并存的 `pnpm-lock.yaml` | `node-version-pinned`、`single-lockfile` |
| 依赖清晰度 | 移除 `sync/index.candidate.ts`；`SyncObjectManagementCard` 改为直接导入具体 sync 模块，应用代码不再导入 427 导出根 barrel。`expo export` 的 HBC 从 28,674,020 变为 28,679,536 字节（+5.5 KB），因此这条按依赖边界记录，不按体积收益记录 | `no-root-sync-barrel-imports`、`candidate-barrel-removed` |
| 原生模板 | 模板与 `android/app/src/main` 的包名占位符归一后逐文件比对，34 对全部一致 | `native-templates-match-checked-in-sources` |
| CI | 新增 `.github/workflows/ci.yml`：类型检查、依赖契约、发布配置、公开评测、Android debug Kotlin 编译 | workflow 文件 |
| 公开评测 | 新增 `run-public-evals.mjs`，28 个自足脚本全部通过；历史私用夹具（如 `morning-fresh-handoff`）不在公开套件内 | `npm run test:public` |
| 记忆查询 | 为 `memories` 增加 `updated_at`、`type/archived_at`、`source/date`、`last_active_at` 四个索引；新增 Python 查询计划审计 | `npm run audit:memory` 4/4 使用索引 |
| App 启动结构 | 6 个 body-signal/Mi Band 启动 effect 收敛到 `useCompanionBodyRuntimes`；App.tsx 2080→2057 行、93→88 个 import | `barrel-and-app-import-budget` |
| 前台调度 | `useAppRuntimeScheduler` 的三条 interval 合并为一条 2s 前台时钟，60s/240s 到期由计数器派生 | `runtime-single-foreground-clock` |
| 安全/隐私文档 | 新增 `SECURITY.md`、`PRIVACY.md` | 文件 |

## 验证命令

```bash
cd app
npm ci
npm run check          # tsc + 依赖契约 + 发布配置
npm run test:public    # 28 个自足 eval
```

本机执行结果：

- `npm run check`：13/13 配置检查通过，TypeScript 无错误。
- `npm run test:public`：28/28 通过。
- `npm run audit:memory`：4/4 热路径查询使用索引。
- `npm run postinstall`：8/8 依赖契约通过，6 个补丁全部应用。
- `npx expo export --platform android`：导出资产 53,399,794 → 34,317,236 字节（−19.1 MB，字体子集）；HBC 28,674,020 → 28,679,536 字节（+5.5 KB，本轮新增策略代码），不把依赖边界改动算作体积收益。
- 全量 `scripts/*eval*.cjs`：按各自要求的 cwd 运行，40/41 通过；唯一未通过的是 `morning-fresh-handoff-eval.cjs` 的 8 个等待夹具，UPSTREAM.md 已记录该历史失败，未修改生产行为或断言去掩盖。

## 仍需构建/真机验证

- `assembleRelease` 需要本机 Android SDK、JDK 17 和 `junluoReleaseStoreFile`；当前环境没有 Java/Android SDK，无法在这里产出 APK。
- ABI 拆分后的实际 APK 体积、签名、Zipalign 和安装升级需要构建环境确认；按 194 MB 通用包与字体/ABI 改动估算，单 ABI 包应显著下降，但未在本机实测。
- 无障碍/相机/手环/锁机浮层的真机行为、后台耗电和厂商兼容性未在本轮验证。
- `morning-fresh-handoff-eval.cjs` 的等待夹具仍是已知历史问题，未在本轮修复。

## 后续可继续

- 继续把 `App.tsx` 的交互后运行时按需加载（Metro 当前不提供稳定异步 chunk，需先验证 Expo 导出行为）。
- 给工具注册加场景化 top-N 白名单，并补一张高风险工具的确认/审计矩阵。
- 统一 Expo SDK 54 的 Reanimated 4/新架构迁移，单独处理 6 个 postinstall 生命周期补丁。
