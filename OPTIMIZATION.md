# 源码优化记录

本文件记录本轮在公开树上完成的优化项、验证命令和仍未在本机验证的边界。所有改动都可以用下文的命令复现；APK 构建与真机行为需要 Android SDK、JDK 17 和实际设备。

## 已完成

| 项 | 变更 | 证据 |
| --- | --- | --- |
| 备份隐私 | 14 个数据库及其 `-wal`/`-shm`、AsyncStorage 的 `RKStorage` 全部加入两份备份规则；12 个用户媒体/工具目录从 `files/` 备份排除；`SecureStore` 继续排除 | `backup-rules-cover-all-databases`、`backup-rules-cover-user-files` |
| 模型端点 | 新增 `src/ai/networkEndpointPolicy.ts`；所有模型 HTTP 走 `modelFetch`，只允许 HTTPS 或回环/私有网段 HTTP；公网明文在请求前拒绝 | `network-endpoint-policy-eval` 19 项；`connection-test-error-eval` 23 项 |
| 字体包体 | `Xiaolai-Regular.ttf` 22.2 MB → `Xiaolai-Subset.ttf` 3.0 MB；GB2312 + Latin + 仓库文本字符，缺失字符由系统字体回退 | `scripts/subset-font.py` 报告 `missingCharacters: 0`；`bundled-font-is-subset` |
| ABI 包体 | Gradle 开启四 ABI splits，关闭 universal APK | `abi-splits-enabled` |
| Release 签名 | 移除 release 的 debug 回退；新增本地 keystore 属性与 `verifyReleaseSigning`，缺失时直接失败 | `release-signing-not-debug`；`npm run postinstall` 通过 |
| 依赖契约 | 新增 `assert-patched-dependencies.mjs`，postinstall 先校验 8 个被修补依赖，再打补丁 | `npm run verify:deps` 8/8 |
| Node/锁文件 | 新增 `.nvmrc`（22）、`engines`；删除并存的 `pnpm-lock.yaml` | `node-version-pinned`、`single-lockfile` |
| 启动包体 | 移除 `sync/index.candidate.ts`；`SyncObjectManagementCard` 改为直接导入具体 sync 模块，不再把 427 导出 barrel 拖进 bundle | `no-root-sync-barrel-imports`、`candidate-barrel-removed` |
| 原生模板 | 模板与 `android/app/src/main` 的包名占位符归一后逐文件比对，34 对全部一致 | `native-templates-match-checked-in-sources` |
| CI | 新增 `.github/workflows/ci.yml`：类型检查、依赖契约、发布配置、公开评测、Android debug Kotlin 编译 | workflow 文件 |
| 公开评测 | 新增 `run-public-evals.mjs`，28 个自足脚本全部通过；历史私用夹具（如 `morning-fresh-handoff`）不在公开套件内 | `npm run test:public` |
| 记忆查询 | 为 `memories` 增加 `updated_at`、`type/archived_at`、`source/date`、`last_active_at` 四个索引；新增 Python 查询计划审计 | `npm run audit:memory` 4/4 使用索引 |
| 安全/隐私文档 | 新增 `SECURITY.md`、`PRIVACY.md` | 文件 |

## 验证命令

```bash
cd app
npm ci
npm run check          # tsc + 依赖契约 + 发布配置
npm run test:public    # 28 个自足 eval
```

本机执行结果：

- `npm run check`：12/12 配置检查通过，TypeScript 无错误。
- `npm run test:public`：28/28 通过。
- `npm run audit:memory`：4/4 热路径查询使用索引。
- `npm run postinstall`：8/8 依赖契约通过，6 个补丁全部应用。
- 全量 `scripts/*eval*.cjs`：按各自要求的 cwd 运行，40/41 通过；唯一未通过的是 `morning-fresh-handoff-eval.cjs` 的 8 个等待夹具，UPSTREAM.md 已记录该历史失败，未修改生产行为或断言去掩盖。

## 仍需构建/真机验证

- `assembleRelease` 需要本机 Android SDK、JDK 17 和 `junluoReleaseStoreFile`；当前环境没有 Java/Android SDK，无法在这里产出 APK。
- ABI 拆分后的实际 APK 体积、签名、Zipalign 和安装升级需要构建环境确认；按 194 MB 通用包与字体/ABI 改动估算，单 ABI 包应显著下降，但未在本机实测。
- 无障碍/相机/手环/锁机浮层的真机行为、后台耗电和厂商兼容性未在本轮验证。
- `morning-fresh-handoff-eval.cjs` 的等待夹具仍是已知历史问题，未在本轮修复。

## 后续可继续

- 将 `App.tsx` 的 93 个顶层 import/29 个 effect 按首屏/交互后/显式开启三档拆分。
- 把 `useAppRuntimeScheduler` 的三条 interval 收敛为单一调度器，并在前后台切换时批量暂停。
- 继续把 `src/sync` 的按域入口替代大 barrel，并给工具注册加场景化 top-N 白名单。
- 统一 Expo SDK 54 的 Reanimated 4/新架构迁移，单独处理 6 个 postinstall 生命周期补丁。
