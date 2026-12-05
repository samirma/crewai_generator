/**
 * @jest-environment node
 */
import { PassThrough } from 'stream';
import Modem from 'docker-modem';
import type Docker from 'dockerode';
import { streamDockerLogsToController } from '../stream.service';

/** One Docker multiplexed-stream frame: 8-byte header (type, 0, 0, 0, uint32 length) + payload. */
const frame = (type: 1 | 2, text: string) => {
    const payload = Buffer.from(text, 'utf8');
    const header = Buffer.alloc(8);
    header.writeUInt8(type, 0);
    header.writeUInt32BE(payload.length, 4);
    return Buffer.concat([header, payload]);
};

/** Re-chunks a buffer into pieces of the given size, so frames and headers straddle 'data' events. */
const rechunk = (buffer: Buffer, size: number) => {
    const chunks: Buffer[] = [];
    for (let i = 0; i < buffer.length; i += size) chunks.push(buffer.subarray(i, i + size));
    return chunks;
};

const run = async (frames: Buffer[], chunkSize: number, wait: () => Promise<{ StatusCode: number }>) => {
    const enqueued: string[] = [];
    let closed!: () => void;
    const done = new Promise<void>(resolve => { closed = resolve; });
    const controller = {
        enqueue: jest.fn((text: string) => { enqueued.push(text); }),
        close: jest.fn(() => closed()),
        error: jest.fn(),
    } as unknown as ReadableStreamDefaultController;
    const container = { modem: new Modem(), wait: jest.fn(wait) } as unknown as Docker.Container;
    const dockerStream = new PassThrough();

    streamDockerLogsToController(
        controller, dockerStream, container,
        { stdout: '', stderr: '', status: 'skipped' }, 'success', undefined,
        'docker run --rm python-runner /bin/sh /workspace/run_crew.sh', Date.now()
    );
    for (const chunk of rechunk(Buffer.concat(frames), chunkSize)) dockerStream.write(chunk);
    dockerStream.end();
    await done;

    const lines = enqueued.join('').split('\n').filter(line => line !== '');
    const resultLine = lines.find(line => line.startsWith('RESULT: '));
    return {
        logLines: lines.filter(line => !line.startsWith('RESULT: ')),
        result: resultLine ? JSON.parse(resultLine.slice('RESULT: '.length)) : null,
    };
};

const CREW_FRAMES = [
    frame(1, '--- Running pre_docker_run.sh ---\npip ins'),
    frame(1, 'talled\n'),
    frame(2, 'pre warn\n'),
    frame(1, '--- pre_docker_run.sh finished with exit code 0 ---\n--- Running main script ---\n'),
    frame(1, 'crew output 1\n    indented ü\ncrew '),
    frame(2, 'a warning\n'),
    frame(1, 'output 2\nCrew Execution successful\n--- Main script finished with exit code 0 ---\ntrailing'),
];

const EXPECTED_LINES = [
    'DOCKER_COMMAND: docker run --rm python-runner /bin/sh /workspace/run_crew.sh',
    'PRE_DOCKER_LOG: --- Running pre_docker_run.sh ---',
    'PRE_DOCKER_LOG: pip installed',
    'PRE_DOCKER_ERROR: pre warn',
    'LOG: --- pre_docker_run.sh finished with exit code 0 ---',
    'LOG: --- Running main script ---',
    'LOG: crew output 1',
    'LOG:     indented ü',
    'LOG_ERROR: a warning',
    'LOG: crew output 2',
    'LOG: Crew Execution successful',
    'LOG: --- Main script finished with exit code 0 ---',
    'LOG: trailing',
];

describe('streamDockerLogsToController', () => {
    beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => { });
        jest.spyOn(console, 'warn').mockImplementation(() => { });
    });
    afterEach(() => jest.restoreAllMocks());

    it.each([1, 5, 9, 4096])('demuxes frames split into %i-byte chunks into one prefixed frame per line', async (chunkSize) => {
        const { logLines, result } = await run(CREW_FRAMES, chunkSize, async () => ({ StatusCode: 0 }));

        expect(logLines).toEqual(EXPECTED_LINES);
        expect(result.overallStatus).toBe('success');
        expect(result.preDockerRun.status).toBe('success');
        expect(result.mainScript.status).toBe('success');
        expect(result.mainScript.stderr).toBe('pre warn\na warning\n');
    });

    it('detects the pre-docker skip marker', async () => {
        const { logLines } = await run([
            frame(1, '--- /workspace/pre_docker_run.sh not found, skipping. ---\n--- Running main script ---\n'),
        ], 3, async () => ({ StatusCode: 0 }));

        expect(logLines.slice(1)).toEqual([
            'LOG: --- /workspace/pre_docker_run.sh not found, skipping. ---',
            'LOG: --- Running main script ---',
        ]);
    });

    it('infers the exit code from the output when container.wait() fails', async () => {
        const ok = await run(CREW_FRAMES, 7, async () => { throw new Error('no such container'); });
        expect(ok.result.overallStatus).toBe('success');

        const failed = await run([frame(1, '--- Running main script ---\nTraceback\n')], 7, async () => { throw new Error('no such container'); });
        expect(failed.result.overallStatus).toBe('failure');
    });

    it('keeps going without throwing when the client has disconnected', async () => {
        const controller = {
            enqueue: jest.fn(() => { throw new TypeError('Invalid state: Controller is already closed'); }),
            close: jest.fn(() => { throw new TypeError('Invalid state: Controller is already closed'); }),
            error: jest.fn(),
        } as unknown as ReadableStreamDefaultController;
        const wait = jest.fn(async () => ({ StatusCode: 0 }));
        const container = { modem: new Modem(), wait } as unknown as Docker.Container;
        const dockerStream = new PassThrough();

        streamDockerLogsToController(controller, dockerStream, container, { stdout: '', stderr: '', status: 'skipped' }, 'success', undefined, undefined, Date.now());
        expect(() => {
            dockerStream.write(Buffer.concat(CREW_FRAMES));
            dockerStream.end();
        }).not.toThrow();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(wait).toHaveBeenCalledTimes(1);
        expect(controller.close).toHaveBeenCalled();
    });
});
