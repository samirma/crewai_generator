import {
    LineSplitter,
    controlFrame,
    isProjectContainerName,
    logFrames,
    parseExecutionStreamLine,
    parseRunnerContainerName,
} from '../executionStream';

const FULL_ID = 'a'.repeat(52) + '0123456789ab';

describe('LineSplitter', () => {
    it('holds a partial line until the rest arrives', () => {
        const splitter = new LineSplitter();
        expect(splitter.push('LOG: hel')).toEqual([]);
        expect(splitter.push('lo\nLOG: wor')).toEqual(['LOG: hello']);
        expect(splitter.push('ld\n')).toEqual(['LOG: world']);
        expect(splitter.flush()).toEqual([]);
    });

    it('strips a trailing carriage return and flushes the remainder', () => {
        const splitter = new LineSplitter();
        expect(splitter.push('a\r\nb\r\nRESULT: {}')).toEqual(['a', 'b']);
        expect(splitter.flush()).toEqual(['RESULT: {}']);
        expect(splitter.flush()).toEqual([]);
    });

    it('reassembles a CONTAINER_ID frame split across three chunks', () => {
        const splitter = new LineSplitter();
        const lines = [
            ...splitter.push('LOG: step 5/5 DONE'),
            ...splitter.push(controlFrame('CONTAINER_ID:', FULL_ID).slice(0, 7)),
            ...splitter.push(controlFrame('CONTAINER_ID:', FULL_ID).slice(7)),
        ];
        expect(lines).toEqual(['LOG: step 5/5 DONE', `CONTAINER_ID: ${FULL_ID}`]);
    });
});

describe('frame builders', () => {
    it('puts control frames on their own line', () => {
        expect(controlFrame('CONTAINER_ID:', 'abc')).toBe('\nCONTAINER_ID: abc\n');
    });

    it('emits one newline-terminated frame per line', () => {
        expect(logFrames('LOG:', ['a', '', '  b'])).toBe('LOG: a\nLOG: \nLOG:   b\n');
        expect(logFrames('LOG:', [])).toBe('');
    });
});

describe('parseExecutionStreamLine', () => {
    it.each([
        ['CONTAINER_ID: abc123', [{ type: 'containerId', containerId: 'abc123' }]],
        ['DOCKER_COMMAND: docker run --rm img /bin/sh /workspace/run_crew.sh', [{ type: 'dockerCommand', command: 'docker run --rm img /bin/sh /workspace/run_crew.sh' }]],
        ['RESULT: {"overallStatus":"success"}', [{ type: 'result', payload: '{"overallStatus":"success"}' }]],
        ['STREAMLIT_URL: http://localhost:8502', [{ type: 'streamlitUrl', url: 'http://localhost:8502' }]],
        ['LOG: hello', [{ type: 'log', text: 'hello' }]],
        ['LOG_ERROR: boom', [{ type: 'log', text: '[stderr] boom' }]],
        ['LOG_RAW: raw bytes', [{ type: 'log', text: 'raw bytes' }]],
        ['PRE_DOCKER_LOG: installing', [{ type: 'log', text: '[pre-docker] installing' }]],
        ['PRE_DOCKER_ERROR: warn', [{ type: 'log', text: '[pre-docker][stderr] warn' }]],
        ['PRE_DOCKER_LOG_RAW: x', [{ type: 'log', text: '[pre-docker] x' }]],
        ['plain line', [{ type: 'log', text: 'plain line' }]],
    ])('parses %j', (line, expected) => {
        expect(parseExecutionStreamLine(line)).toEqual(expected);
    });

    it('keeps indentation after the separator space', () => {
        expect(parseExecutionStreamLine('LOG:     File "main.py", line 3')).toEqual([
            { type: 'log', text: '    File "main.py", line 3' },
        ]);
        expect(parseExecutionStreamLine('LOG: ')).toEqual([{ type: 'log', text: '' }]);
    });

    it('detects a STREAMLIT_URL printed by the crew inside a LOG frame', () => {
        expect(parseExecutionStreamLine('LOG: STREAMLIT_URL: http://localhost:8510')).toEqual([
            { type: 'log', text: 'STREAMLIT_URL: http://localhost:8510' },
            { type: 'streamlitUrl', url: 'http://localhost:8510' },
        ]);
    });

    it('does not treat crew output mentioning RESULT: as the run result', () => {
        expect(parseExecutionStreamLine('LOG: RESULT: {"a":1}')).toEqual([{ type: 'log', text: 'RESULT: {"a":1}' }]);
    });

    it('recovers a CONTAINER_ID glued onto the end of a partial log line', () => {
        expect(parseExecutionStreamLine(`LOG: #8 DONE 0.0sCONTAINER_ID: ${FULL_ID}`)).toEqual([
            { type: 'log', text: '#8 DONE 0.0s' },
            { type: 'containerId', containerId: FULL_ID },
        ]);
    });

    it('leaves non-hex CONTAINER_ID mentions in log text alone', () => {
        expect(parseExecutionStreamLine('LOG: set CONTAINER_ID: my-container')).toEqual([
            { type: 'log', text: 'set CONTAINER_ID: my-container' },
        ]);
    });
});

describe('container names', () => {
    it('parses project and start time from python-runner container names', () => {
        expect(parseRunnerContainerName('python-runner-default-1733400000000')).toEqual({ projectName: 'default', startedAt: 1733400000000 });
        expect(parseRunnerContainerName('/python-runner-my-proj_2-1733400000000')).toEqual({ projectName: 'my-proj_2', startedAt: 1733400000000 });
        expect(parseRunnerContainerName('kimi-proxy')).toBeNull();
        expect(parseRunnerContainerName('python-runner-bad name-1')).toBeNull();
    });

    it('matches a project exactly, not projects sharing its prefix', () => {
        expect(isProjectContainerName('python-runner-foo-1733400000000', 'foo')).toBe(true);
        expect(isProjectContainerName('python-runner-foo-bar-1733400000000', 'foo')).toBe(false);
        expect(isProjectContainerName('python-runner-foo-bar-1733400000000', 'foo-bar')).toBe(true);
    });
});
