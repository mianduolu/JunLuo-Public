/**
 * JunLuo's own identity for the phone-usage filters.
 *
 * The trial identity (`com.anonymous.junluo.trial`, 君落试用) stays canonical.
 * The maintainer build (`com.anonymous.junluo.dev`, 君落) coexists with the
 * trial app on the same device (same signature, different applicationId), so
 * every "is this JunLuo itself" check must recognise both packages — otherwise
 * the maintainer app would list its own usage among third-party apps.
 *
 * Titles cover the launcher labels the native collector reports back; the
 * package list is the authoritative match.
 */
export const JUNLUO_OWN_PACKAGES = [
  'com.anonymous.junluo.trial',
  'com.anonymous.junluo.dev',
];

export const JUNLUO_OWN_TITLES = ['君落试用', '君落', 'junluo'];

export function isJunluoOwnPackage(source?: string | null): boolean {
  const normalized = source?.trim().toLowerCase() ?? '';
  return JUNLUO_OWN_PACKAGES.includes(normalized);
}

export function isJunluoOwnTitle(title?: string | null): boolean {
  const normalized = title?.trim().toLowerCase() ?? '';
  return JUNLUO_OWN_TITLES.includes(normalized);
}
