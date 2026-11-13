/**
 * @jest-environment node
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveCodexCredentials } from '../codex.auth';

const NOW = 1_800_000_000_000;

describe('resolveCodexCredentials', () => {
  let dir: string;
  let authFile: string;
  const savedEnv = { ...process.env };
  const realFetch = global.fetch;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-auth-'));
    authFile = path.join(dir, 'auth.json');
    process.env.OPENCODE_AUTH_PATH = authFile;
    delete process.env.TEST_TOKEN;
    delete process.env.TEST_ACCOUNT;
    process.env.OPENAI_OAUTH_CLIENT_ID = 'test-client-id';
    global.fetch = jest.fn();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.env = { ...savedEnv };
    global.fetch = realFetch;
  });

  const writeAuth = (openai: object) =>
    fs.writeFileSync(authFile, JSON.stringify({ other: { type: 'api', key: 'x' }, openai }));
  const readAuth = () => JSON.parse(fs.readFileSync(authFile, 'utf-8'));

  it('uses a valid opencode token over env vars, without refreshing', async () => {
    writeAuth({ type: 'oauth', access: 'oc-token', refresh: 'r1', accountId: 'oc-acct', expires: NOW + 3_600_000 });
    process.env.TEST_TOKEN = 'env-token';
    process.env.TEST_ACCOUNT = 'env-acct';
    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).resolves.toEqual({
      accessToken: 'oc-token',
      accountId: 'oc-acct',
      source: 'opencode',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('refreshes an expired opencode token and saves the rotated tokens back', async () => {
    writeAuth({ type: 'oauth', access: 'old', refresh: 'r1', accountId: 'oc-acct', expires: NOW - 1 });
    process.env.TEST_TOKEN = 'stale-env-token';
    process.env.TEST_ACCOUNT = 'env-acct';
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'new', refresh_token: 'r2', expires_in: 7200 }),
    });

    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).resolves.toEqual({
      accessToken: 'new',
      accountId: 'oc-acct',
      source: 'opencode-refreshed',
    });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://auth.openai.com/oauth/token');
    const body = new URLSearchParams(init.body);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('r1');
    expect(body.get('client_id')).toBe('test-client-id');

    const saved = readAuth();
    expect(saved.openai).toMatchObject({ type: 'oauth', access: 'new', refresh: 'r2', accountId: 'oc-acct' });
    expect(saved.openai.expires).toBeGreaterThan(Date.now());
    expect(saved.other).toEqual({ type: 'api', key: 'x' }); // other providers untouched
  });

  it('shares one refresh between concurrent calls', async () => {
    writeAuth({ type: 'oauth', access: 'old', refresh: 'r1', accountId: 'oc-acct', expires: NOW - 1 });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'new', refresh_token: 'r2', expires_in: 7200 }),
    });
    const results = await Promise.all([
      resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW),
      resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW),
    ]);
    expect(results.map(r => r.accessToken)).toEqual(['new', 'new']);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not fall back to stale env vars when the refresh fails', async () => {
    writeAuth({ type: 'oauth', access: 'old', refresh: 'r1', accountId: 'oc-acct', expires: NOW - 1 });
    process.env.TEST_TOKEN = 'stale-env-token';
    process.env.TEST_ACCOUNT = 'env-acct';
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).rejects.toThrow(/opencode auth login/);
    expect(readAuth().openai.access).toBe('old'); // file unchanged on failure
  });

  it('explains that OPENAI_OAUTH_CLIENT_ID is needed when refreshing without it', async () => {
    writeAuth({ type: 'oauth', access: 'old', refresh: 'r1', accountId: 'oc-acct', expires: NOW - 1 });
    delete process.env.OPENAI_OAUTH_CLIENT_ID;
    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).rejects.toThrow(/OPENAI_OAUTH_CLIENT_ID/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('falls back to env vars when there is no opencode login', async () => {
    process.env.TEST_TOKEN = 'env-token';
    process.env.TEST_ACCOUNT = 'env-acct';
    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).resolves.toMatchObject({
      accountId: 'env-acct',
      source: 'env',
    });
  });

  it('asks for a login when nothing is configured', async () => {
    await expect(resolveCodexCredentials('TEST_TOKEN', 'TEST_ACCOUNT', NOW)).rejects.toThrow(/opencode auth login/);
  });
});
