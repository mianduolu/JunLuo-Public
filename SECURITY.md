# Security notes — JunLuo public trial

This repository is a **sideloaded, self-hosted Android companion app**. It is not
a hardened consumer product, and it has no server-side control plane. The notes
below describe the trust boundaries that exist in the source tree; they are not a
claim that every device build has been independently audited.

## Trust boundaries

| Boundary | What crosses it | Current control |
| --- | --- | --- |
| Model provider | Chat text, memory/persona material, tool schemas; tool calls come back | `modelFetch` / `assertModelEndpointAllowed`: HTTPS, or HTTP only for loopback/private/link-local hosts; a process-wide `installModelEndpointFetchGuard` covers headless/older call sites; user-supplied API key stays in the device store |
| Tool agent → device | App launch, accessibility snapshots/clicks/text input, files, HTTP, camera observation, credentials | `toolAgentPermissionGate`, `toolPermissionPrompt`, `toolAgentConfirmationPresenter`, `toolAgentSideEffectGatePolicy`, `toolAuditStore`; review the gate before enabling automatic tool use |
| Accessibility service | Window content, gestures, text injection across apps | `canRetrieveWindowContent` + `canPerformGestures` are required for phone restriction and the tool bridge; keep the service off unless those features are needed |
| Notification listener | App label + notification event metadata (not body text) | Reported as `private` activity; no notification body is read by `JunLuoNotificationListenerService` |
| Camera / BLE | Foreground camera observations, Mi Band GATT heart rate/sleep | Android foreground-service permissions, runtime guards, camera database excluded from backup |
| Sync | Chat/memory/config objects between paired devices | HKDF-SHA256 + XChaCha20-Poly1305 + Ed25519 chunk protocol; keys stay device-local (`SecureStore` excluded from backup) |
| Android backup | App databases and preferences | User-content/health databases and `SecureStore` are excluded in `junluo_backup_rules.xml` and `junluo_data_extraction_rules.xml` |

## Release controls

- Release builds must use a local, non-debug keystore. `verifyReleaseSigning`
  fails `assembleRelease` / `bundleRelease` when `junluoReleaseStoreFile` is not
  configured; debug signing is never the release fallback.
- `npm run check` verifies TypeScript, the patched dependency contract, backup
  excludes, ABI splits, native template parity, the bundled font subset and the
  absence of root sync-barrel imports.
- `npm run test:public` runs the curated self-contained RAM checks. It does not
  replace device or real-provider testing.
- CI runs the same commands plus a debug Kotlin compile.

## Known limitations

- The APK is distributed outside an app store. There is no store scan, no OTA
  update channel (`expo.modules.updates.ENABLED=false`) and no remote revocation.
- `android:usesCleartextTraffic="true"` remains because LAN model endpoints are a
  supported deployment. The app-level model policy blocks public cleartext
  endpoints, but other WebView/tool HTTP paths should still be reviewed before
  enabling untrusted content.
- `MANAGE_EXTERNAL_STORAGE`, `QUERY_ALL_PACKAGES`, `PACKAGE_USAGE_STATS` and the
  accessibility service are broad by design for the device-integration features;
  remove the features or narrow the permissions for a store build.
- Native templates are kept in sync by `scripts/verify-release-config.mjs`;
  package placeholders are normalized before comparison.

## Reporting

Open a GitHub security advisory or issue with a minimal reproduction and no
secrets, recordings, databases or personal data. Do not attach a real keystore,
API key, chat export or device dump.
