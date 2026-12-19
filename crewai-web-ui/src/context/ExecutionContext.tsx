"use client";

import React, { createContext, useContext, useState, useRef, ReactNode, useCallback, useEffect } from 'react';
import type { ExecutionResult as ExecutionResultType } from '../app/api/execute/types';
import { parsePhasedOutputsFromStdout } from '@/utils/outputParser';
import { LineSplitter, parseExecutionStreamLine, parseRunnerContainerName } from '@/utils/executionStream';

export interface PhasedOutput {
    taskName: string;
    output: string;
}

export interface ProjectExecutionState {
    isExecutingScript: boolean;
    scriptExecutionError: string;
    scriptLogOutput: string[];
    dockerCommandToDisplay: string;
    phasedOutputs: PhasedOutput[];
    scriptExecutionDuration: number | null;
    hasExecutionAttempted: boolean;
    scriptTimerKey: number;
    containerId: string | null;
    finalExecutionStatus: string | null;
    finalExecutionResult: ExecutionResultType | null;
    isStopRequested: boolean;
    stopError: string | null;
    executionStartTime: number | null;
    streamlitUrl: string | null;
}

const initialProjectState: ProjectExecutionState = {
    isExecutingScript: false,
    scriptExecutionError: "",
    scriptLogOutput: [],
    dockerCommandToDisplay: "",
    phasedOutputs: [],
    scriptExecutionDuration: null,
    hasExecutionAttempted: false,
    scriptTimerKey: 0,
    containerId: null,
    finalExecutionStatus: null,
    finalExecutionResult: null,
    isStopRequested: false,
    stopError: null,
    executionStartTime: null,
    streamlitUrl: null,
};

/** Log lines are buffered in a ref and copied into React state at most this often. */
export const LOG_FLUSH_INTERVAL_MS = 200;

interface ExecutionContextType {
    executionStates: Record<string, ProjectExecutionState>; // Key is projectName or 'default'
    handleExecuteScript: (projectName?: string, scriptName?: string) => Promise<void>;
    stopExecution: (projectName?: string) => Promise<void>;
    resetExecutionState: (projectName?: string) => void;
    playSuccessSound: () => void;
    playErrorSound: () => void;
    getProjectState: (projectName?: string) => ProjectExecutionState;
}

interface ContainerSummary {
    id: string;
    names: string;
    state: string;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const ExecutionContext = createContext<ExecutionContextType | undefined>(undefined);

export const ExecutionProvider = ({ children }: { children: ReactNode }) => {
    // Master state: Map of project names to their state
    const [executionStates, setExecutionStates] = useState<Record<string, ProjectExecutionState>>({});
    const executionStatesRef = useRef(executionStates);

    useEffect(() => {
        executionStatesRef.current = executionStates;
    }, [executionStates]);

    const scriptSuccessSoundRef = useRef<HTMLAudioElement | null>(null);
    const scriptErrorSoundRef = useRef<HTMLAudioElement | null>(null);

    // Full log per project. Appending to state line by line made every LOG frame copy the whole
    // log (quadratic for 30k+ lines), so lines collect here and are flushed on a timer.
    const logBuffersRef = useRef<Record<string, string[]>>({});
    const flushTimersRef = useRef<Record<string, ReturnType<typeof setTimeout> | undefined>>({});
    // Projects whose execution stream (run or reattach) is currently being read.
    const activeStreamsRef = useRef<Set<string>>(new Set());
    // Projects for which the user pressed Stop during the current run.
    const stopRequestedRef = useRef<Set<string>>(new Set());

    // Helper to update a specific project's state
    const updateProjectState = useCallback((projectName: string, updates: Partial<ProjectExecutionState> | ((prev: ProjectExecutionState) => Partial<ProjectExecutionState>)) => {
        setExecutionStates(prev => {
            const currentState = prev[projectName] || initialProjectState;
            const newValues = typeof updates === 'function' ? updates(currentState) : updates;

            return {
                ...prev,
                [projectName]: {
                    ...currentState,
                    ...newValues
                }
            };
        });
    }, []);

    const flushLog = useCallback((projectName: string) => {
        const timer = flushTimersRef.current[projectName];
        if (timer) clearTimeout(timer);
        flushTimersRef.current[projectName] = undefined;
        const lines = (logBuffersRef.current[projectName] || []).slice();
        updateProjectState(projectName, { scriptLogOutput: lines });
    }, [updateProjectState]);

    const appendLog = useCallback((projectName: string, lines: string[], immediate = false) => {
        if (lines.length === 0) return;
        const buffer = logBuffersRef.current[projectName] ?? (logBuffersRef.current[projectName] = []);
        for (const line of lines) buffer.push(line);
        if (immediate) {
            flushLog(projectName);
        } else if (!flushTimersRef.current[projectName]) {
            flushTimersRef.current[projectName] = setTimeout(() => flushLog(projectName), LOG_FLUSH_INTERVAL_MS);
        }
    }, [flushLog]);

    const clearLog = useCallback((projectName: string) => {
        const timer = flushTimersRef.current[projectName];
        if (timer) clearTimeout(timer);
        flushTimersRef.current[projectName] = undefined;
        logBuffersRef.current[projectName] = [];
    }, []);

    useEffect(() => {
        const timers = flushTimersRef.current;
        return () => {
            Object.values(timers).forEach(timer => timer && clearTimeout(timer));
        };
    }, []);

    const getProjectState = useCallback((projectName: string = 'default') => {
        return executionStates[projectName] || initialProjectState;
    }, [executionStates]);

    const playSuccessSound = useCallback(() => {
        scriptSuccessSoundRef.current?.play().catch(e => console.error("Error playing success sound:", e));
    }, []);

    const playErrorSound = useCallback(() => {
        scriptErrorSoundRef.current?.play().catch(e => console.error("Error playing error sound:", e));
    }, []);

    /**
     * Reads an /api/execute or /api/execute/logs response body to the end, applying every
     * control frame to the project's state. Step outputs are parsed once, from the full log,
     * when the stream ends.
     */
    const consumeExecutionStream = useCallback(async (
        projectName: string,
        body: ReadableStream<Uint8Array>,
        options: { allowStreamlit: boolean; startTime: number }
    ) => {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        const splitter = new LineSplitter();

        const applyResult = (result: ExecutionResultType) => {
            const stopped = stopRequestedRef.current.has(projectName) && result.overallStatus !== 'success';
            // Extract error message from the result if it failed
            const resultError = result.overallStatus === 'failure' && result.mainScript?.stderr
                ? result.mainScript.stderr
                : result.error || '';
            updateProjectState(projectName, {
                finalExecutionResult: result,
                finalExecutionStatus: stopped ? 'stopped' : (result.overallStatus || "unknown"),
                isExecutingScript: false,
                isStopRequested: false,
                scriptExecutionDuration: (Date.now() - options.startTime) / 1000,
                scriptExecutionError: stopped ? '' : resultError,
            });
            if (result.overallStatus === 'success') {
                playSuccessSound();
            } else if (!stopped) {
                playErrorSound();
            }
        };

        const handleLines = (lines: string[]) => {
            const updates: Partial<ProjectExecutionState> = {};
            const logLines: string[] = [];
            const results: ExecutionResultType[] = [];
            for (const line of lines) {
                if (line.trim() === "") continue;
                for (const event of parseExecutionStreamLine(line)) {
                    switch (event.type) {
                        case 'containerId':
                            updates.containerId = event.containerId;
                            break;
                        case 'dockerCommand':
                            updates.dockerCommandToDisplay = event.command;
                            break;
                        case 'streamlitUrl':
                            if (options.allowStreamlit) updates.streamlitUrl = event.url;
                            break;
                        case 'log':
                            logLines.push(event.text);
                            break;
                        case 'result':
                            try {
                                results.push(JSON.parse(event.payload));
                            } catch (e) {
                                console.error("Failed to parse RESULT JSON:", e);
                                logLines.push(`ERROR: Failed to parse result: ${e}`);
                            }
                            break;
                    }
                }
            }
            appendLog(projectName, logLines);
            if (Object.keys(updates).length > 0) updateProjectState(projectName, updates);
            results.forEach(applyResult);
        };

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                handleLines(splitter.push(decoder.decode(value, { stream: true })));
            }
            // A final frame without a trailing newline is still a frame (e.g. RESULT: at the very end).
            handleLines([...splitter.push(decoder.decode()), ...splitter.flush()]);
        } finally {
            flushLog(projectName);
            const phasedOutputs = parsePhasedOutputsFromStdout((logBuffersRef.current[projectName] || []).join('\n'));
            const stopped = stopRequestedRef.current.has(projectName);
            stopRequestedRef.current.delete(projectName);
            updateProjectState(projectName, prev => ({
                phasedOutputs,
                // Stream ended without a RESULT frame
                ...(prev.isExecutingScript ? {
                    isExecutingScript: false,
                    isStopRequested: false,
                    scriptExecutionDuration: (Date.now() - options.startTime) / 1000,
                    ...(stopped ? { finalExecutionStatus: 'stopped' } : {}),
                } : {}),
            }));
        }
    }, [appendLog, flushLog, updateProjectState, playSuccessSound, playErrorSound]);

    const stopExecution = useCallback(async (projectName: string = 'default') => {
        const containerId = executionStatesRef.current[projectName]?.containerId ?? null;

        stopRequestedRef.current.add(projectName);
        updateProjectState(projectName, {
            isStopRequested: true,
            stopError: null,
            streamlitUrl: null // Clear Streamlit URL to hide the button immediately
        });
        appendLog(projectName, [containerId
            ? `[stop] Requesting container stop (${containerId.slice(0, 12)})...`
            : `[stop] Requesting container stop (no container ID received yet, stopping containers of project '${projectName}')...`
        ], true);

        let nothingRunning = false;
        try {
            const response = await fetch('/api/stop', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // projectName lets the server fall back to a name lookup if the ID is stale or missing.
                body: JSON.stringify(containerId ? { containerId, projectName } : { projectName }),
            });
            let data: { error?: string } = {};
            try {
                data = await response.json();
            } catch {
                // non-JSON error body
            }
            if (!response.ok) {
                nothingRunning = response.status === 404;
                throw new Error(data.error || `Stop request failed with status ${response.status}`);
            }

            appendLog(projectName, ["[stop] Container stopped by user request."], true);
            if (!activeStreamsRef.current.has(projectName)) {
                // No stream is reading this run, so no RESULT frame will arrive to end it.
                stopRequestedRef.current.delete(projectName);
                updateProjectState(projectName, prev => ({
                    isExecutingScript: false,
                    isStopRequested: false,
                    finalExecutionStatus: 'stopped',
                    scriptExecutionDuration: prev.executionStartTime ? (Date.now() - prev.executionStartTime) / 1000 : null,
                }));
            }
        } catch (error) {
            const message = errorMessage(error);
            console.error("Error stopping execution:", error);
            stopRequestedRef.current.delete(projectName);
            appendLog(projectName, [`[stop] ERROR: ${message}`], true);
            const runIsOver = nothingRunning && !activeStreamsRef.current.has(projectName);
            updateProjectState(projectName, {
                isStopRequested: false,
                stopError: message,
                // Nothing running and nothing streaming: clear the stale "executing" state.
                ...(runIsOver ? { isExecutingScript: false } : {}),
            });
        }
    }, [appendLog, updateProjectState]);

    const resetExecutionState = useCallback((projectName: string = 'default') => {
        clearLog(projectName);
        stopRequestedRef.current.delete(projectName);
        setExecutionStates(prev => ({
            ...prev,
            [projectName]: initialProjectState
        }));
    }, [clearLog]);

    const handleExecuteScript = useCallback(async (projectName: string = 'default', scriptName?: string) => {
        // One run per project: a second stream would share (and clobber) this project's state and log.
        if (activeStreamsRef.current.has(projectName)) return;
        const startTime = Date.now();
        clearLog(projectName);
        stopRequestedRef.current.delete(projectName);
        activeStreamsRef.current.add(projectName);
        // Reset state for this project
        updateProjectState(projectName, prev => ({
            ...initialProjectState,
            hasExecutionAttempted: true,
            isExecutingScript: true,
            scriptTimerKey: prev.scriptTimerKey + 1,
            executionStartTime: startTime,
        }));

        try {
            const bodyPayload: { projectName?: string; scriptName?: string } = projectName === 'default' ? {} : { projectName };
            if (scriptName) {
                bodyPayload.scriptName = scriptName;
            }

            const response = await fetch('/api/execute', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(bodyPayload),
            });

            if (!response.ok) {
                let errorText = `API request failed with status ${response.status}`;
                try {
                    const errorData = await response.json();
                    errorText = errorData.error || errorText;
                } catch { }
                throw new Error(errorText);
            }
            if (!response.body) {
                throw new Error("Response body is null");
            }

            await consumeExecutionStream(projectName, response.body, {
                allowStreamlit: scriptName === 'run_streamlit.sh',
                startTime,
            });
        } catch (error) {
            const message = errorMessage(error);
            console.error("Error executing script:", error);
            appendLog(projectName, [`ERROR: ${message}`], true);
            updateProjectState(projectName, {
                isExecutingScript: false,
                scriptExecutionError: message || "Unknown error occurred",
            });
            playErrorSound();
        } finally {
            activeStreamsRef.current.delete(projectName);
        }
    }, [appendLog, clearLog, consumeExecutionStream, updateProjectState, playErrorSound]);

    /** Restores a run that is still going in Docker (e.g. after a page reload) and follows its logs. */
    const attachToRunningContainer = useCallback(async (projectName: string, containerId: string, startedAt: number) => {
        if (activeStreamsRef.current.has(projectName)) return;
        activeStreamsRef.current.add(projectName);
        const startTime = startedAt || Date.now();
        clearLog(projectName);
        stopRequestedRef.current.delete(projectName);
        updateProjectState(projectName, prev => ({
            ...initialProjectState,
            hasExecutionAttempted: true,
            isExecutingScript: true,
            containerId,
            executionStartTime: startTime,
            scriptTimerKey: prev.scriptTimerKey + 1,
        }));
        appendLog(projectName, [`[reattach] Found running container ${containerId.slice(0, 12)}, following its logs...`], true);

        try {
            const response = await fetch(`/api/execute/logs?containerId=${encodeURIComponent(containerId)}`);
            if (!response.ok || !response.body) {
                let message = `status ${response.status}`;
                try {
                    message = (await response.json()).error || message;
                } catch { }
                if (response.status === 404 || response.status === 409) {
                    // Finished between the container listing and this request.
                    appendLog(projectName, [`[reattach] Container is no longer running (${message}).`], true);
                    updateProjectState(projectName, { isExecutingScript: false });
                    return;
                }
                throw new Error(message);
            }
            await consumeExecutionStream(projectName, response.body, { allowStreamlit: true, startTime });
        } catch (error) {
            // Keep the "executing" state so Stop still works; stopExecution ends it.
            appendLog(projectName, [`[reattach] Could not follow container logs: ${errorMessage(error)}. Stop still works.`], true);
        } finally {
            activeStreamsRef.current.delete(projectName);
        }
    }, [appendLog, clearLog, consumeExecutionStream, updateProjectState]);

    // After a reload, execution state is gone but the containers keep running: find them.
    useEffect(() => {
        const abort = new AbortController();
        (async () => {
            try {
                const response = await fetch('/api/containers', { signal: abort.signal });
                if (!response?.ok) return;
                const data = await response.json();
                const containers: ContainerSummary[] = Array.isArray(data?.containers) ? data.containers : [];
                const latestByProject = new Map<string, { id: string; startedAt: number }>();
                for (const container of containers) {
                    if (container.state !== 'running') continue;
                    const parsed = parseRunnerContainerName(container.names || '');
                    if (!parsed) continue;
                    const known = latestByProject.get(parsed.projectName);
                    if (!known || parsed.startedAt > known.startedAt) {
                        latestByProject.set(parsed.projectName, { id: container.id, startedAt: parsed.startedAt });
                    }
                }
                if (abort.signal.aborted) return;
                latestByProject.forEach(({ id, startedAt }, projectName) => {
                    void attachToRunningContainer(projectName, id, startedAt);
                });
            } catch {
                // Docker not reachable or request aborted: nothing to reattach.
            }
        })();
        return () => abort.abort();
    }, [attachToRunningContainer]);

    return (
        <ExecutionContext.Provider value={{
            executionStates,
            handleExecuteScript,
            stopExecution,
            resetExecutionState,
            playSuccessSound,
            playErrorSound,
            getProjectState
        }}>
            {children}
            {/* Hidden Audio Elements */}
            <audio ref={scriptSuccessSoundRef} src="/sounds/script_success.mp3" preload="auto" />
            <audio ref={scriptErrorSoundRef} src="/sounds/script_error.mp3" preload="auto" />
        </ExecutionContext.Provider>
    );
};

export const useExecutionContext = () => {
    const context = useContext(ExecutionContext);
    if (!context) {
        throw new Error('useExecutionContext must be used within an ExecutionProvider');
    }
    return context;
};
