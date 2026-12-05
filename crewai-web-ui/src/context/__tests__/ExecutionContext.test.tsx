import React from 'react';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { ExecutionProvider, useExecutionContext } from '../ExecutionContext';
import * as outputParser from '@/utils/outputParser';

// Mock global fetch
global.fetch = jest.fn();

// Polyfill TextEncoder
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder as any;
global.TextDecoder = TextDecoder as any;

// Mock HTMLMediaElement prototype
Object.defineProperty(global.window.HTMLMediaElement.prototype, 'play', {
    configurable: true,
    get() {
        return jest.fn().mockResolvedValue(undefined); // Start with a default
    },
});
Object.defineProperty(global.window.HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    get() {
        return jest.fn();
    },
});

// Helper component to consume context
const TestComponent = () => {
    const {
        executionStates,
        handleExecuteScript,
        stopExecution,
        resetExecutionState,
        playSuccessSound,
        playErrorSound
    } = useExecutionContext();

    const projectState = executionStates['test-project'] || {};

    return (
        <div>
            <div data-testid="status">{projectState.isExecutingScript ? 'EXECUTING' : 'IDLE'}</div>
            <div data-testid="containerId">{projectState.containerId}</div>
            <div data-testid="logs">{projectState.scriptLogOutput?.join('\n')}</div>
            <div data-testid="error">{projectState.scriptExecutionError}</div>
            <button onClick={() => handleExecuteScript('test-project', 'test-script.py')}>Execute</button>
            <button onClick={() => stopExecution('test-project')}>Stop</button>
            <button onClick={() => resetExecutionState('test-project')}>Reset</button>
            <button onClick={playSuccessSound}>Play Success</button>
            <button onClick={playErrorSound}>Play Error</button>
        </div>
    );
};

describe('ExecutionContext', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders children correctly', () => {
        render(
            <ExecutionProvider>
                <div>Test Child</div>
            </ExecutionProvider>
        );
        expect(screen.getByText('Test Child')).toBeInTheDocument();
    });

    it('throws error when used outside of provider', () => {
        // Prevent console.error from cluttering the test output
        const consoleError = console.error;
        console.error = jest.fn();

        const Thrower = () => {
            useExecutionContext();
            return null;
        };

        expect(() => render(<Thrower />)).toThrow('useExecutionContext must be used within an ExecutionProvider');

        console.error = consoleError;
    });

    it('initializes with default state', () => {
        render(
            <ExecutionProvider>
                <TestComponent />
            </ExecutionProvider>
        );
        expect(screen.getByTestId('status')).toHaveTextContent('IDLE');
        expect(screen.getByTestId('logs')).toHaveTextContent('');
    });

    it('handles successful script execution via mock stream', async () => {
        const mockReader = {
            read: jest.fn()
                .mockResolvedValueOnce({ value: new TextEncoder().encode('LOG: Hello World\n'), done: false })
                .mockResolvedValueOnce({ value: new TextEncoder().encode('RESULT: {"overallStatus": "success"}\n'), done: false })
                .mockResolvedValueOnce({ value: undefined, done: true })
        };

        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            body: {
                getReader: () => mockReader
            }
        });

        render(
            <ExecutionProvider>
                <TestComponent />
            </ExecutionProvider>
        );

        fireEvent.click(screen.getByText('Execute'));

        expect(screen.getByTestId('status')).toHaveTextContent('EXECUTING');

        await waitFor(() => {
            expect(screen.getByTestId('logs')).toHaveTextContent('Hello World');
        });

        await waitFor(() => {
            expect(screen.getByTestId('status')).toHaveTextContent('IDLE');
        });
    });

    it('handles run_streamlit.sh specific logic', async () => {
        const mockReader = {
            read: jest.fn()
                .mockResolvedValueOnce({ value: new TextEncoder().encode('LOG: Starting Streamlit\n'), done: false })
                .mockResolvedValueOnce({ value: new TextEncoder().encode('STREAMLIT_URL: http://localhost:8502\n'), done: false })
                .mockResolvedValueOnce({ value: undefined, done: true })
        };

        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            body: {
                getReader: () => mockReader
            }
        });

        const StreamlitTestComponent = () => {
            const { handleExecuteScript, executionStates } = useExecutionContext();
            const projectState = executionStates['default'] || {};
            return (
                <div>
                    <div data-testid="logs">{executionStates['default']?.scriptLogOutput?.join('\n')}</div>
                    <button onClick={() => handleExecuteScript('default', 'run_streamlit.sh')}>Run Streamlit</button>
                    {projectState.streamlitUrl && (
                        <a href={projectState.streamlitUrl} target="_blank" rel="noopener noreferrer">
                            <button>Open Streamlit</button>
                        </a>
                    )}
                </div>
            )
        };

        render(
            <ExecutionProvider>
                <StreamlitTestComponent />
            </ExecutionProvider>
        );

        fireEvent.click(screen.getByText('Run Streamlit'));

        await waitFor(() => {
            expect(screen.getByTestId('logs')).toHaveTextContent('Starting Streamlit');
        });

        await waitFor(() => {
            expect(screen.getByText('Open Streamlit')).toBeInTheDocument();
            const link = screen.getByText('Open Streamlit').closest('a');
            expect(link).toHaveAttribute('href', 'http://localhost:8502');
        });
    });

    it('shows streamlit button only when url is available', async () => {
        const mockReader = {
            read: jest.fn()
                // Initial log
                .mockResolvedValueOnce({ value: new TextEncoder().encode('LOG: Init\n'), done: false })
                // Then URL
                .mockResolvedValueOnce({ value: new TextEncoder().encode('STREAMLIT_URL: http://localhost:8502\n'), done: false })
                .mockResolvedValueOnce({ value: undefined, done: true })
        };

        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            body: {
                getReader: () => mockReader
            }
        });

        const StreamlitTestComponent = () => {
            const { handleExecuteScript, executionStates } = useExecutionContext();
            const projectState = executionStates['default'] || {};
            return (
                <div>
                    <button onClick={() => handleExecuteScript('default', 'run_streamlit.sh')}>Run Streamlit</button>
                    {projectState.streamlitUrl && (
                        <button>Open Streamlit</button>
                    )}
                </div>
            )
        };

        render(
            <ExecutionProvider>
                <StreamlitTestComponent />
            </ExecutionProvider>
        );

        // Initially button should not exist
        expect(screen.queryByText('Open Streamlit')).not.toBeInTheDocument();

        fireEvent.click(screen.getByText('Run Streamlit'));

        await waitFor(() => {
            expect(screen.getByText('Open Streamlit')).toBeInTheDocument();
        });
    });

    it('handles stop execution', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({})
        });

        render(
            <ExecutionProvider>
                <TestComponent />
            </ExecutionProvider>
        );

        // Setup state indicating running container (simplified, as we can't easily inject state without running a script,
        // but stopExecution checks for containerId. We can simulate a run first or just assume implementation details.
        // Wait, stopExecution returns early if no containerId. So we must have a containerId.)

        // 1. Start execution to get a container ID
        const mockReader = {
            read: jest.fn()
                .mockResolvedValueOnce({ value: new TextEncoder().encode('CONTAINER_ID: 12345\n'), done: false })
                // Hang indefinitely to simulate active stream
                .mockImplementationOnce(() => new Promise(() => { }))
        };
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            body: { getReader: () => mockReader }
        });

        fireEvent.click(screen.getByText('Execute'));

        // Wait for container ID to be set
        await waitFor(() => {
            expect(screen.getByTestId('containerId')).toHaveTextContent('12345');
        });

        fireEvent.click(screen.getByText('Stop'));

        await waitFor(() => {
            // Check logs for stop request
            expect(screen.getByTestId('logs')).toHaveTextContent('Requesting container stop');
        });
    });

    it('resets execution state', async () => {
        render(
            <ExecutionProvider>
                <TestComponent />
            </ExecutionProvider>
        );

        // Directly influence state via execute (mock fail to get some error state quickly)
        (global.fetch as jest.Mock).mockRejectedValue(new Error('Fail'));
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => {
            expect(screen.getByTestId('error')).toHaveTextContent('Fail');
        });

        fireEvent.click(screen.getByText('Reset'));

        expect(screen.getByTestId('error')).toBeEmptyDOMElement();
        expect(screen.getByTestId('logs')).toBeEmptyDOMElement();
    });

    it('plays sounds', async () => {
        const playMock = jest.fn().mockResolvedValue(undefined);
        Object.defineProperty(global.window.HTMLMediaElement.prototype, 'play', {
            configurable: true,
            get() {
                return playMock;
            },
        });

        render(
            <ExecutionProvider>
                <TestComponent />
            </ExecutionProvider>
        );

        fireEvent.click(screen.getByText('Play Success'));
        expect(playMock).toHaveBeenCalled();

        playMock.mockClear();

        fireEvent.click(screen.getByText('Play Error'));
        expect(playMock).toHaveBeenCalled();
    });
});

describe('ExecutionContext stream protocol, stop and reattach', () => {
    const FULL_ID = 'c0ffee'.repeat(10) + 'abcd'; // 64 hex chars
    const PROJECT = 'test-project';

    type FakeResponse = { ok: boolean; status?: number; json?: () => Promise<unknown>; body?: unknown };
    type Route = (init?: RequestInit) => FakeResponse;

    /** A response body whose reader yields the given text chunks, then ends (or hangs). */
    const streamBody = (chunks: string[], { hang = false } = {}) => {
        const encoder = new TextEncoder();
        let i = 0;
        return {
            getReader: () => ({
                read: jest.fn(() => {
                    if (i < chunks.length) return Promise.resolve({ value: encoder.encode(chunks[i++]), done: false });
                    return hang ? new Promise(() => { }) : Promise.resolve({ value: undefined, done: true });
                }),
            }),
        };
    };

    const json = (data: unknown, status = 200): FakeResponse => ({ ok: status < 400, status, json: async () => data });

    /** Routes fetch calls by URL prefix; /api/containers reports nothing running unless overridden. */
    const routeFetch = (routes: Record<string, Route>) => {
        const all: Record<string, Route> = { '/api/containers': () => json({ containers: [] }), ...routes };
        (global.fetch as jest.Mock).mockImplementation((url: string, init?: RequestInit) => {
            const key = Object.keys(all).sort((a, b) => b.length - a.length).find(k => url.startsWith(k));
            return Promise.resolve(key ? all[key](init) : json({ error: 'not found' }, 404));
        });
    };

    const stopCalls = () => (global.fetch as jest.Mock).mock.calls
        .filter(([url]) => url === '/api/stop')
        .map(([, init]) => JSON.parse(init.body));

    const Probe = ({ scriptName }: { scriptName?: string }) => {
        const { executionStates, handleExecuteScript, stopExecution } = useExecutionContext();
        const s = executionStates[PROJECT];
        return (
            <div>
                <div data-testid="status">{s?.isExecutingScript ? 'EXECUTING' : 'IDLE'}</div>
                <div data-testid="containerId">{s?.containerId ?? ''}</div>
                <div data-testid="dockerCommand">{s?.dockerCommandToDisplay ?? ''}</div>
                <pre data-testid="logs">{s?.scriptLogOutput?.join('\n')}</pre>
                <div data-testid="finalStatus">{s?.finalExecutionStatus ?? ''}</div>
                <div data-testid="stopError">{s?.stopError ?? ''}</div>
                <div data-testid="stopRequested">{s?.isStopRequested ? 'yes' : 'no'}</div>
                <pre data-testid="phased">{JSON.stringify(s?.phasedOutputs ?? [])}</pre>
                <button onClick={() => handleExecuteScript(PROJECT, scriptName)}>Execute</button>
                <button onClick={() => stopExecution(PROJECT)}>Stop</button>
            </div>
        );
    };

    const renderProbe = () => render(<ExecutionProvider><Probe /></ExecutionProvider>);
    const text = (id: string) => screen.getByTestId(id).textContent;

    beforeEach(() => {
        (global.fetch as jest.Mock).mockReset();
        jest.spyOn(console, 'error').mockImplementation(() => { });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('reads a CONTAINER_ID frame split across chunks right after a partial line', async () => {
        routeFetch({
            '/api/execute': () => ({
                ok: true,
                body: streamBody([
                    'LOG: Step 1/3 : FROM ubuntu',
                    '\nCONTAI',
                    `NER_ID: ${FULL_ID}\nLOG: crew started\n`,
                    '\nRESULT: {"overallStatus":"success"}\n',
                ]),
            }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => expect(text('finalStatus')).toBe('success'));
        expect(text('containerId')).toBe(FULL_ID);
        expect(text('logs')).toBe('Step 1/3 : FROM ubuntu\ncrew started');
        expect(text('status')).toBe('IDLE');
    });

    it('recovers a CONTAINER_ID glued onto a partial build line', async () => {
        routeFetch({
            '/api/execute': () => ({ ok: true, body: streamBody(['LOG: #8 DONE 0.0s', `CONTAINER_ID: ${FULL_ID}\n`], { hang: true }) }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => expect(text('containerId')).toBe(FULL_ID));
        await waitFor(() => expect(text('logs')).toBe('#8 DONE 0.0s'));
        expect(text('status')).toBe('EXECUTING');
    });

    it('handles DOCKER_COMMAND, PRE_DOCKER_LOG, PRE_DOCKER_ERROR and LOG_RAW frames', async () => {
        routeFetch({
            '/api/execute': () => ({
                ok: true,
                body: streamBody([
                    '\nDOCKER_COMMAND: docker run --rm python-runner /bin/sh /workspace/run_crew.sh\n',
                    'PRE_DOCKER_LOG: --- Running pre_docker_run.sh ---\nPRE_DOCKER_ERROR: pip warning\n',
                    'LOG: --- pre_docker_run.sh finished with exit code 0 ---\nLOG_RAW: raw\nLOG_ERROR: oops\n',
                ]),
            }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => expect(text('status')).toBe('IDLE'));
        expect(text('dockerCommand')).toBe('docker run --rm python-runner /bin/sh /workspace/run_crew.sh');
        expect(text('logs')).toBe([
            '[pre-docker] --- Running pre_docker_run.sh ---',
            '[pre-docker][stderr] pip warning',
            '--- pre_docker_run.sh finished with exit code 0 ---',
            'raw',
            '[stderr] oops',
        ].join('\n'));
    });

    it('applies a RESULT frame that ends the stream without a trailing newline', async () => {
        routeFetch({
            '/api/execute': () => ({
                ok: true,
                body: streamBody(['LOG: done\n', '\nRESULT: {"overallStatus":"failure","error":"bad"}']),
            }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => expect(text('finalStatus')).toBe('failure'));
        expect(text('logs')).toBe('done');
    });

    it('parses step outputs once, from the full log, instead of on every line', async () => {
        const spy = jest.spyOn(outputParser, 'parsePhasedOutputsFromStdout');
        const logLines = Array.from({ length: 300 }, (_, i) =>
            i === 150 ? '[ResearchAgent] - research - Task Output: findings' : `line ${i}`);
        routeFetch({
            '/api/execute': () => ({
                ok: true,
                body: streamBody([...logLines.map(l => `LOG: ${l}\n`), '\nRESULT: {"overallStatus":"success"}\n']),
            }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));

        await waitFor(() => expect(text('finalStatus')).toBe('success'));
        await waitFor(() => expect(text('phased')).not.toBe('[]'));
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy).toHaveBeenCalledWith(logLines.join('\n'));
        const expected = jest.requireActual('@/utils/outputParser').parsePhasedOutputsFromStdout(logLines.join('\n'));
        expect(JSON.parse(text('phased') || '[]')).toEqual(expected);
        expect(expected.length).toBe(2);
    });

    it('stops by project name when no container ID has arrived yet', async () => {
        routeFetch({
            '/api/execute': () => ({ ok: true, body: streamBody(['LOG: #3 building image\n'], { hang: true }) }),
            '/api/stop': () => json({ message: 'ok', removed: [FULL_ID] }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));
        await waitFor(() => expect(text('logs')).toContain('building image'));

        fireEvent.click(screen.getByText('Stop'));

        await waitFor(() => expect(stopCalls()).toEqual([{ projectName: PROJECT }]));
        await waitFor(() => expect(text('logs')).toContain('Container stopped by user request'));
        expect(text('logs')).toContain('Requesting container stop');
        expect(text('stopRequested')).toBe('yes'); // stays "Stopping…" until the stream ends
        expect(text('stopError')).toBe('');
    });

    it('stops by container ID when one is known, and reports a stopped run', async () => {
        let finishStream: (value: { value: undefined; done: true }) => void = () => { };
        const encoder = new TextEncoder();
        const reads = [
            Promise.resolve({ value: encoder.encode(`\nCONTAINER_ID: ${FULL_ID}\n`), done: false }),
            new Promise(resolve => { finishStream = resolve; }),
        ];
        routeFetch({
            '/api/execute': () => ({ ok: true, body: { getReader: () => ({ read: () => reads.shift() ?? Promise.resolve({ done: true }) }) } }),
            '/api/stop': () => json({ message: 'ok', removed: [FULL_ID] }),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));
        await waitFor(() => expect(text('containerId')).toBe(FULL_ID));

        fireEvent.click(screen.getByText('Stop'));
        await waitFor(() => expect(stopCalls()).toEqual([{ containerId: FULL_ID, projectName: PROJECT }]));

        // Container removed: the server's stream ends without a success result.
        await act(async () => { finishStream({ value: undefined, done: true }); });
        await waitFor(() => expect(text('status')).toBe('IDLE'));
        expect(text('finalStatus')).toBe('stopped');
        expect(text('stopRequested')).toBe('no');
    });

    it('shows a stop error instead of returning silently', async () => {
        routeFetch({
            '/api/execute': () => ({ ok: true, body: streamBody([`\nCONTAINER_ID: ${FULL_ID}\n`], { hang: true }) }),
            '/api/stop': () => json({ error: 'Failed to stop container: daemon unreachable' }, 500),
        });
        renderProbe();
        fireEvent.click(screen.getByText('Execute'));
        await waitFor(() => expect(text('containerId')).toBe(FULL_ID));

        fireEvent.click(screen.getByText('Stop'));

        await waitFor(() => expect(text('stopError')).toBe('Failed to stop container: daemon unreachable'));
        expect(text('stopRequested')).toBe('no');
        expect(text('status')).toBe('EXECUTING');
        expect(text('logs')).toContain('[stop] ERROR: Failed to stop container: daemon unreachable');
    });

    it('reattaches to a running container found after a reload and follows its logs', async () => {
        routeFetch({
            '/api/containers': () => json({
                containers: [
                    { id: 'abc123def456', names: `python-runner-${PROJECT}-1733400000000`, state: 'running' },
                    { id: 'fff000111222', names: 'python-runner-other-1733400000001', state: 'exited' },
                ],
            }),
            '/api/execute/logs': () => ({ ok: true, body: streamBody([`\nCONTAINER_ID: ${FULL_ID}\n`, 'LOG: agent thinking\n'], { hang: true }) }),
            '/api/stop': () => json({ message: 'ok', removed: [FULL_ID] }),
        });
        renderProbe();

        await waitFor(() => expect(text('status')).toBe('EXECUTING'));
        await waitFor(() => expect(text('containerId')).toBe(FULL_ID));
        await waitFor(() => expect(text('logs')).toContain('agent thinking'));
        const urls = (global.fetch as jest.Mock).mock.calls.map(([url]) => url);
        expect(urls).toContain('/api/execute/logs?containerId=abc123def456');
        expect(urls.filter((u: string) => u.startsWith('/api/execute/logs'))).toHaveLength(1);

        fireEvent.click(screen.getByText('Stop'));
        await waitFor(() => expect(stopCalls()).toEqual([{ containerId: FULL_ID, projectName: PROJECT }]));
    });

    it('keeps Stop usable when logs cannot be followed, and clears the run once nothing is running', async () => {
        routeFetch({
            '/api/containers': () => json({
                containers: [{ id: 'abc123def456', names: `python-runner-${PROJECT}-1733400000000`, state: 'running' }],
            }),
            '/api/execute/logs': () => json({ error: 'Failed to follow container logs' }, 500),
            '/api/stop': () => json({ error: `No running container found for project '${PROJECT}'` }, 404),
        });
        renderProbe();

        await waitFor(() => expect(text('logs')).toContain('Could not follow container logs'));
        expect(text('status')).toBe('EXECUTING');
        expect(text('containerId')).toBe('abc123def456');

        fireEvent.click(screen.getByText('Stop'));
        await waitFor(() => expect(text('status')).toBe('IDLE'));
        expect(text('stopError')).toContain('No running container found');
    });
});
