/**
 * Shared pieces of the `/api/execute` (and `/api/execute/logs`) stream protocol.
 *
 * The server sends newline-delimited frames. Every frame starts on its own line with one of
 * the prefixes below; log frames carry exactly one log line each. This module is imported by
 * both the API routes (framing) and `ExecutionContext.tsx` (parsing), so the two sides stay in step.
 */

export const STREAM_PREFIX = {
    CONTAINER_ID: 'CONTAINER_ID:',
    DOCKER_COMMAND: 'DOCKER_COMMAND:',
    RESULT: 'RESULT:',
    STREAMLIT_URL: 'STREAMLIT_URL:',
    LOG: 'LOG:',
    LOG_ERROR: 'LOG_ERROR:',
    LOG_RAW: 'LOG_RAW:',
    PRE_DOCKER_LOG: 'PRE_DOCKER_LOG:',
    PRE_DOCKER_ERROR: 'PRE_DOCKER_ERROR:',
    PRE_DOCKER_LOG_RAW: 'PRE_DOCKER_LOG_RAW:',
} as const;

/** Text prepended to log lines in `scriptLogOutput` so the origin of a line stays visible. */
export const LOG_LINE_TAG = {
    STDERR: '[stderr] ',
    PRE_DOCKER: '[pre-docker] ',
    PRE_DOCKER_STDERR: '[pre-docker][stderr] ',
} as const;

/** Saved project names (see /api/save) and therefore the `<project>` part of container names. */
export const PROJECT_NAME_RE = /^[a-zA-Z0-9_-]+$/;

const CONTAINER_NAME_RE = /^\/?python-runner-(.+)-(\d+)$/;

/** Name given to execution containers by docker.service.ts: `python-runner-<project>-<Date.now()>`. */
export function parseRunnerContainerName(name: string): { projectName: string; startedAt: number } | null {
    const match = CONTAINER_NAME_RE.exec(name.trim());
    if (!match || !PROJECT_NAME_RE.test(match[1])) return null;
    return { projectName: match[1], startedAt: Number(match[2]) };
}

/** True only for `python-runner-<projectName>-<timestamp>`, so "foo" never matches "foo-bar"'s containers. */
export function isProjectContainerName(name: string, projectName: string): boolean {
    return parseRunnerContainerName(name)?.projectName === projectName;
}

/**
 * Splits a text stream into complete lines, holding back a trailing partial line until the
 * next chunk (or `flush()`). Strips a trailing `\r` from each line.
 */
export class LineSplitter {
    private pending = '';

    push(chunk: string): string[] {
        if (!chunk) return [];
        const text = this.pending + chunk;
        const parts = text.split('\n');
        this.pending = parts.pop() ?? '';
        return parts.map(stripCarriageReturn);
    }

    flush(): string[] {
        const rest = this.pending;
        this.pending = '';
        return rest ? [stripCarriageReturn(rest)] : [];
    }
}

function stripCarriageReturn(line: string): string {
    return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/** A control frame, always on its own line regardless of what was sent before it. */
export function controlFrame(prefix: string, value: string): string {
    return `\n${prefix} ${value}\n`;
}

/** One frame per line, each newline-terminated. */
export function logFrames(prefix: string, lines: string[]): string {
    let out = '';
    for (const line of lines) out += `${prefix} ${line}\n`;
    return out;
}

export type ExecutionStreamEvent =
    | { type: 'containerId'; containerId: string }
    | { type: 'dockerCommand'; command: string }
    | { type: 'streamlitUrl'; url: string }
    | { type: 'result'; payload: string }
    | { type: 'log'; text: string };

// A container ID glued onto the end of another line (an older server sent CONTAINER_ID without a
// leading newline right after raw build output). Only hex IDs are accepted, so ordinary log text
// that merely mentions the word is left alone.
const GLUED_CONTAINER_ID_RE = /CONTAINER_ID:\s*([0-9a-f]{12,64})\s*$/;

/** Removes the prefix and the single separator space after it, keeping any further indentation. */
function contentAfter(line: string, prefix: string): string {
    const rest = line.slice(prefix.length);
    return rest.startsWith(' ') ? rest.slice(1) : rest;
}

function logEvents(text: string): ExecutionStreamEvent[] {
    const events: ExecutionStreamEvent[] = [{ type: 'log', text }];
    const trimmed = text.trimStart();
    // The generated main.py prints `STREAMLIT_URL: <url>` on stdout, which arrives as a LOG frame.
    if (trimmed.startsWith(STREAM_PREFIX.STREAMLIT_URL)) {
        const url = trimmed.slice(STREAM_PREFIX.STREAMLIT_URL.length).trim();
        if (url) events.push({ type: 'streamlitUrl', url });
    }
    return events;
}

/** Parses one complete line of the execution stream into zero or more events. */
export function parseExecutionStreamLine(line: string): ExecutionStreamEvent[] {
    if (!line.startsWith(STREAM_PREFIX.CONTAINER_ID)) {
        const glued = GLUED_CONTAINER_ID_RE.exec(line);
        if (glued && glued.index > 0) {
            const before = line.slice(0, glued.index);
            const events = before.trim() ? parseExecutionStreamLine(before) : [];
            return [...events, { type: 'containerId', containerId: glued[1] }];
        }
    }

    const P = STREAM_PREFIX;
    if (line.startsWith(P.CONTAINER_ID)) {
        const containerId = contentAfter(line, P.CONTAINER_ID).trim();
        return containerId ? [{ type: 'containerId', containerId }] : [];
    }
    if (line.startsWith(P.DOCKER_COMMAND)) {
        return [{ type: 'dockerCommand', command: contentAfter(line, P.DOCKER_COMMAND).trim() }];
    }
    if (line.startsWith(P.RESULT)) {
        return [{ type: 'result', payload: contentAfter(line, P.RESULT).trim() }];
    }
    if (line.startsWith(P.STREAMLIT_URL)) {
        const url = contentAfter(line, P.STREAMLIT_URL).trim();
        return url ? [{ type: 'streamlitUrl', url }] : [];
    }
    if (line.startsWith(P.LOG)) return logEvents(contentAfter(line, P.LOG));
    if (line.startsWith(P.LOG_ERROR)) return [{ type: 'log', text: LOG_LINE_TAG.STDERR + contentAfter(line, P.LOG_ERROR) }];
    if (line.startsWith(P.LOG_RAW)) return logEvents(contentAfter(line, P.LOG_RAW));
    if (line.startsWith(P.PRE_DOCKER_LOG)) return [{ type: 'log', text: LOG_LINE_TAG.PRE_DOCKER + contentAfter(line, P.PRE_DOCKER_LOG) }];
    if (line.startsWith(P.PRE_DOCKER_ERROR)) return [{ type: 'log', text: LOG_LINE_TAG.PRE_DOCKER_STDERR + contentAfter(line, P.PRE_DOCKER_ERROR) }];
    if (line.startsWith(P.PRE_DOCKER_LOG_RAW)) return [{ type: 'log', text: LOG_LINE_TAG.PRE_DOCKER + contentAfter(line, P.PRE_DOCKER_LOG_RAW) }];

    // Unprefixed line: shouldn't happen with the current server, kept as plain log text.
    return logEvents(line);
}
