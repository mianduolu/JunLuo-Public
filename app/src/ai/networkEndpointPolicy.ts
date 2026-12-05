// Model endpoints may be local (Ollama, LM Studio, a LAN gateway) or remote.
// Android permits cleartext app-wide for those LAN endpoints, so the app has to
// enforce the boundary itself: HTTPS everywhere, or HTTP only inside a private
// network / loopback address. This keeps `http://192.168.x.x:11434` working
// without silently allowing `http://public-host/v1`.
const PRIVATE_HOST_SUFFIXES = ['.local', '.lan', '.home', '.internal', '.localhost'];

function normalizedHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = normalizedHostname(hostname);
  if (!host) return false;
  if (host === 'localhost' || host === 'host.docker.internal') return true;
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number);
    if (octets.some((part) => part > 255)) return false;
    const [a, b] = octets;
    return a === 0
      || a === 10
      || a === 127
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127);
  }

  // IPv6 loopback, link-local and unique-local ranges.
  if (host === '::1' || host === '::') return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(host)) return true;
  return false;
}

export function isModelEndpointUrlAllowed(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol === 'https:') return true;
    if (url.protocol !== 'http:') return false;
    return isPrivateOrLocalHostname(url.hostname);
  } catch {
    return false;
  }
}

export function assertModelEndpointAllowed(rawUrl: string): void {
  if (!isModelEndpointUrlAllowed(rawUrl)) {
    throw new Error('model-endpoint-requires-https-or-private-network');
  }
}

// All model HTTP calls (chat, gifts, life envelopes, connection tests) go
// through this wrapper so a public cleartext endpoint cannot be reached by
// accident. Tool HTTP requests keep their own explicit policy.
export function modelFetch(url: string, init?: Parameters<typeof fetch>[1]): Promise<Response> {
  assertModelEndpointAllowed(url);
  return fetch(url, init);
}

const GUARD_FLAG = Symbol.for('junluo.modelEndpointFetchGuard');
type GuardedFetch = typeof fetch & { [GUARD_FLAG]?: true };

function isModelApiPath(url: string): boolean {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '');
    return /\/(chat\/completions|completions|embeddings|responses|messages)$/.test(path);
  } catch {
    return false;
  }
}

/**
 * Installs one process-wide guard for model calls that bypass `modelFetch`
 * (scheduled jobs, headless tasks, older modules). Non-model HTTP is untouched.
 */
export function installModelEndpointFetchGuard(): void {
  const current = globalThis.fetch as GuardedFetch | undefined;
  if (!current || current[GUARD_FLAG]) return;
  const guarded = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = typeof input === 'string' ? input
      : input instanceof URL ? input.toString()
        : (input as { url?: string }).url;
    if (typeof url === 'string' && isModelApiPath(url)) assertModelEndpointAllowed(url);
    return current(input, init);
  }) as GuardedFetch;
  guarded[GUARD_FLAG] = true;
  globalThis.fetch = guarded;
}
