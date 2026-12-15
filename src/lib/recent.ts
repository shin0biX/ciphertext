const OPT_IN_KEY = 'cipherpad:remember_recent';
const LIST_KEY = 'cipherpad:recent_slugs';
const MAX_RECENT = 6;

export function isRecentWorkspacesEnabled(): boolean {
  try {
    return window.localStorage.getItem(OPT_IN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setRecentWorkspacesEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.setItem(OPT_IN_KEY, 'true');
    } else {
      window.localStorage.removeItem(OPT_IN_KEY);
      window.localStorage.removeItem(LIST_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getRecentWorkspaces(): string[] {
  if (!isRecentWorkspacesEnabled()) return [];
  try {
    const raw = window.localStorage.getItem(LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentWorkspace(slug: string): void {
  if (!isRecentWorkspacesEnabled()) return;
  try {
    const existing = getRecentWorkspaces().filter((item) => item !== slug);
    const next = [slug, ...existing].slice(0, MAX_RECENT);
    window.localStorage.setItem(LIST_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function clearRecentWorkspaces(): void {
  try {
    window.localStorage.removeItem(LIST_KEY);
  } catch {
    // ignore storage errors
  }
}
