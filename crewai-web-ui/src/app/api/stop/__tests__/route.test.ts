/**
 * @jest-environment node
 */
import { execFile } from 'child_process';
import { POST } from '../route';

jest.mock('child_process', () => ({ execFile: jest.fn() }));

const execFileMock = execFile as unknown as jest.Mock;
type Reply = { stdout?: string; stderr?: string; fail?: boolean };

const RUNNER_INSPECT: Reply = { stdout: 'abc123def456full /python-runner-proj-1733400000000\n' };

/** Answers `docker inspect|ps|rm ...` calls; records the argument arrays. */
const dockerReplies = (replies: { inspect?: Reply; ps?: Reply; rm?: Reply }) => {
    execFileMock.mockImplementation((file: string, args: string[], callback: (err: unknown, out?: unknown) => void) => {
        const reply = (args[0] === 'ps' ? replies.ps : args[0] === 'inspect' ? (replies.inspect ?? RUNNER_INSPECT) : replies.rm) ?? {};
        if (reply.fail) {
            callback(Object.assign(new Error('Command failed'), { stderr: reply.stderr ?? '' }));
        } else {
            callback(null, { stdout: reply.stdout ?? '', stderr: '' });
        }
    });
};

const post = (body: unknown) => POST(new Request('http://localhost/api/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
}));

const calls = () => execFileMock.mock.calls.map(([file, args]) => [file, ...args]);

describe('POST /api/stop', () => {
    beforeEach(() => {
        execFileMock.mockReset();
        jest.spyOn(console, 'log').mockImplementation(() => { });
        jest.spyOn(console, 'warn').mockImplementation(() => { });
        jest.spyOn(console, 'error').mockImplementation(() => { });
    });
    afterEach(() => jest.restoreAllMocks());

    it.each([
        [{}],
        [{ projectName: 'foo; rm -rf ~' }],
        [{ projectName: '../workspace' }],
        [{ containerId: 'abc $(whoami)' }],
        [{ containerId: 42 }],
    ])('rejects %j without running docker', async (body) => {
        const res = await post(body);
        expect(res.status).toBe(400);
        expect(execFileMock).not.toHaveBeenCalled();
    });

    it('removes a container by ID with an argument array', async () => {
        dockerReplies({});
        const res = await post({ containerId: 'abc123def456' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ removed: ['abc123def456'] });
        expect(calls()).toEqual([
            ['docker', 'inspect', '--format', '{{.Id}} {{.Name}}', 'abc123def456'],
            ['docker', 'rm', '-f', 'abc123def456full'],
        ]);
    });

    it('refuses to remove a container that is not an execution container', async () => {
        dockerReplies({ inspect: { stdout: 'ffff0000 /mcp-searxng\n' } });
        const res = await post({ containerId: 'mcp-searxng' });
        expect(res.status).toBe(403);
        expect(calls().some(([, sub]) => sub === 'rm')).toBe(false);
    });

    it('refuses a container of another project', async () => {
        dockerReplies({});
        const res = await post({ containerId: 'abc123def456', projectName: 'other' });
        expect(res.status).toBe(403);
        expect(calls().some(([, sub]) => sub === 'rm')).toBe(false);
    });

    it('rejects a non-JSON request without running docker', async () => {
        const res = await POST(new Request('http://localhost/api/stop', {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ containerId: 'abc123def456' }),
        }));
        expect(res.status).toBe(415);
        expect(execFileMock).not.toHaveBeenCalled();
    });

    it('removes only the exact project containers when stopping by project name', async () => {
        dockerReplies({
            ps: { stdout: 'id1 python-runner-foo-1733400000000\nid2 python-runner-foo-bar-1733400000001\n' },
        });
        const res = await post({ projectName: 'foo' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ removed: ['id1'] });
        expect(calls()).toEqual([
            ['docker', 'ps', '--no-trunc', '--filter', 'name=python-runner-foo-', '--format', '{{.ID}} {{.Names}}'],
            ['docker', 'rm', '-f', 'id1'],
        ]);
    });

    it('returns 404 when the project has no running container', async () => {
        dockerReplies({ ps: { stdout: '' } });
        const res = await post({ projectName: 'default' });
        expect(res.status).toBe(404);
        expect((await res.json()).error).toMatch(/No running container found for project 'default'/);
        expect(calls().some(([, sub]) => sub === 'rm')).toBe(false);
    });

    it('falls back to the project name when the given container cannot be removed', async () => {
        let rmCalls = 0;
        execFileMock.mockImplementation((file: string, args: string[], callback: (err: unknown, out?: unknown) => void) => {
            if (args[0] === 'ps') return callback(null, { stdout: 'id9 python-runner-proj-1733400000000\n', stderr: '' });
            if (args[0] === 'inspect') return callback(Object.assign(new Error('Command failed'), { stderr: 'No such object: stale' }));
            rmCalls += 1;
            return callback(null, { stdout: '', stderr: '' });
        });
        const res = await post({ containerId: 'stale', projectName: 'proj' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ removed: ['id9'] });
        expect(rmCalls).toBe(1);
    });

    it('reports docker errors', async () => {
        dockerReplies({ rm: { fail: true, stderr: 'Cannot connect to the Docker daemon' } });
        const res = await post({ containerId: 'abc123def456' });
        expect(res.status).toBe(500);
        expect((await res.json()).error).toBe('Failed to stop container: Cannot connect to the Docker daemon');
    });
});
