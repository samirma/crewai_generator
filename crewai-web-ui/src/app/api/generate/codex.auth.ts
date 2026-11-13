import fs from 'fs/promises';
import os from 'os';
import path from 'path';

export interface CodexCredentials {
  accessToken: string;
  accountId: string;
  source: 'opencode' | 'opencode-refreshed' | 'env';
}

interface OpencodeOpenAIAuth {
  type?: string;
  access?: string;
  refresh?: string;
  accountId?: string;
  expires?: number; // epoch ms
}

// Same OAuth endpoint opencode uses for its ChatGPT login. The client id
// (opencode's ChatGPT OAuth client) comes from OPENAI_OAUTH_CLIENT_ID in .env.
const OPENAI_OAUTH_TOKEN_URL = 'https://auth.openai.com/oauth/token';

// Treat tokens expiring within this window as already expired.
const EXPIRY_MARGIN_MS = 5 * 60_000;

export function opencodeAuthPath(): string {
  return (
    process.env.OPENCODE_AUTH_PATH ||
    path.join(os.homedir(), '.local', 'share', 'opencode', 'auth.json')
  );
}

let refreshInFlight: Promise<CodexCredentials> | null = null;

/**
 * Exchanges the refresh token for a new access token and writes the result
 * back into opencode's auth.json. Writing back is required: OpenAI rotates the
 * refresh token, so keeping the new one only in memory would log opencode out.
 */
async function refreshOpencodeToken(authPath: string, entry: OpencodeOpenAIAuth): Promise<CodexCredentials> {
  const clientId = process.env.OPENAI_OAUTH_CLIENT_ID;
  if (!clientId) {
    throw new Error(
      'The ChatGPT login has expired and OPENAI_OAUTH_CLIENT_ID is not set in crewai-web-ui/.env, so it ' +
        'cannot be refreshed. Set it, or run an opencode command with an OpenAI model to refresh the login.'
    );
  }
  const response = await fetch(OPENAI_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: entry.refresh as string,
      client_id: clientId,
    }).toString(),
  });
  if (!response.ok) {
    throw new Error(
      `Refreshing the ChatGPT login failed (HTTP ${response.status}). Sign in again with ` +
        '`opencode auth login` (OpenAI → ChatGPT), then retry.'
    );
  }
  const data = await response.json();
  if (typeof data?.access_token !== 'string') {
    throw new Error('Refreshing the ChatGPT login returned no access token.');
  }

  // Re-read so concurrent edits by opencode to other providers are preserved.
  const raw = JSON.parse(await fs.readFile(authPath, 'utf-8'));
  raw.openai = {
    ...raw.openai,
    type: 'oauth',
    access: data.access_token,
    refresh: typeof data.refresh_token === 'string' ? data.refresh_token : entry.refresh,
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    accountId: entry.accountId,
  };
  const tmp = `${authPath}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(raw, null, 2), { mode: 0o600 });
  await fs.rename(tmp, authPath);

  return { accessToken: data.access_token, accountId: entry.accountId as string, source: 'opencode-refreshed' };
}

/**
 * Resolves ChatGPT (Codex backend) OAuth credentials.
 *
 * 1. opencode's auth.json (`openai` entry from `opencode auth login`), read
 *    fresh on every call. An expired token is refreshed and saved back, the
 *    same way opencode does it.
 * 2. Only when there is no opencode ChatGPT login at all: the env vars named
 *    by the model config (a manual snapshot that goes stale quickly).
 */
export async function resolveCodexCredentials(
  tokenEnv: string,
  accountIdEnv: string | undefined,
  now: number = Date.now()
): Promise<CodexCredentials> {
  const authPath = opencodeAuthPath();
  let entry: OpencodeOpenAIAuth | undefined;
  try {
    const raw = JSON.parse(await fs.readFile(authPath, 'utf-8'));
    entry = raw?.openai;
  } catch {
    // No opencode login on this machine; fall through to env vars.
  }

  if (entry?.type === 'oauth' && entry.access && entry.accountId) {
    if (typeof entry.expires !== 'number' || entry.expires - EXPIRY_MARGIN_MS > now) {
      return { accessToken: entry.access, accountId: entry.accountId, source: 'opencode' };
    }
    if (!entry.refresh) {
      throw new Error(
        `The ChatGPT login in ${authPath} has expired and has no refresh token. ` +
          'Sign in again with `opencode auth login`, then retry.'
      );
    }
    if (!refreshInFlight) {
      refreshInFlight = refreshOpencodeToken(authPath, entry).finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }

  const accessToken = process.env[tokenEnv];
  const accountId = accountIdEnv ? process.env[accountIdEnv] : undefined;
  if (accessToken && accountId) {
    return { accessToken, accountId, source: 'env' };
  }

  throw new Error(
    `No ChatGPT credentials found: log in with \`opencode auth login\` (OpenAI → ChatGPT) ` +
      `or set ${tokenEnv} and ${accountIdEnv ?? 'the account id env var'}.`
  );
}
