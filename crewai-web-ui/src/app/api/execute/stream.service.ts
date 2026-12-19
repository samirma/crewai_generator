import { Buffer } from 'buffer';
import { Writable } from 'stream';
import { StringDecoder } from 'string_decoder';
import type Docker from 'dockerode';
import { processDockerStreamAndFinalize } from './executionResult.service';
import { ExecutionResult, StageOutput } from './types';
import { LineSplitter, STREAM_PREFIX, controlFrame, logFrames } from '../../../utils/executionStream';

// Markers printed by workspace/run_crew.sh and run_streamlit.sh (a contract with those scripts).
const PRE_DOCKER_START_MARKER = "--- Running pre_docker_run.sh ---";
const PRE_DOCKER_END_MARKER_PREFIX = "--- pre_docker_run.sh finished with exit code ";
const PRE_DOCKER_SKIP_MARKER = "--- /workspace/pre_docker_run.sh not found, skipping. ---";

// Used only when the container's exit code can't be read (e.g. it was already auto-removed).
const SUCCESS_MARKERS = [
  "Crew Execution successful",
  "--- Main script finished with exit code 0 ---",
  "--- Streamlit script finished with exit code 0 ---",
];

/** Enqueue that becomes a no-op once the client has gone away (reload, closed tab). */
export function createSafeEnqueue(controller: ReadableStreamDefaultController): (text: string) => void {
  let closed = false;
  return (text: string) => {
    if (closed || !text) return;
    try {
      controller.enqueue(text);
    } catch {
      closed = true;
    }
  };
}

/** Tracks whether the current line belongs to pre_docker_run.sh, line by line. */
function createPreDockerClassifier() {
  let inPreDockerScript = false;
  let preDockerScriptFinished = false;
  return (line: string): boolean => {
    if (!preDockerScriptFinished) {
      if (line.includes(PRE_DOCKER_START_MARKER)) {
        inPreDockerScript = true;
      }
      if (line.includes(PRE_DOCKER_SKIP_MARKER)) {
        preDockerScriptFinished = true;
        inPreDockerScript = false;
      }
      if (inPreDockerScript && line.startsWith(PRE_DOCKER_END_MARKER_PREFIX)) {
        inPreDockerScript = false;
        preDockerScriptFinished = true;
      }
    }
    return inPreDockerScript;
  };
}

/**
 * Streams a Docker multiplexed stdout/stderr stream (from `container.attach` or
 * `container.logs({ follow: true })`) to the client as one prefixed frame per line, then sends
 * the final `RESULT:` frame once the stream ends.
 */
export function streamDockerLogsToController(
  controller: ReadableStreamDefaultController,
  dockerStream: NodeJS.ReadableStream,
  container: Docker.Container,
  preHostRunResult: StageOutput,
  setupOverallStatus: 'success' | 'failure',
  setupError: string | undefined,
  retrievedDockerCommand: string | undefined,
  scriptStartTime: number
): void {
  const enqueue = createSafeEnqueue(controller);
  let finished = false;
  const close = () => {
    try {
      controller.close();
    } catch {
      // already closed or cancelled by the client
    }
  };

  if (retrievedDockerCommand) {
    enqueue(controlFrame(STREAM_PREFIX.DOCKER_COMMAND, retrievedDockerCommand));
  }

  // Start waiting right away: once the container exits, AutoRemove may delete it before a
  // wait() issued after the stream ends could reach the daemon.
  const exitCodePromise: Promise<number | null> = container.wait().then(
    (res: { StatusCode: number }) => res.StatusCode,
    (err: Error) => {
      console.warn("container.wait() failed; exit code will be inferred from output:", err.message);
      return null;
    }
  );

  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  const isPreDockerLine = createPreDockerClassifier();

  const makeSink = (isStderr: boolean) => {
    const decoder = new StringDecoder('utf8');
    const splitter = new LineSplitter();
    const chunks = isStderr ? stderrChunks : stdoutChunks;

    const emit = (lines: string[]) => {
      let out = '';
      for (const line of lines) {
        const inPre = isPreDockerLine(line);
        const prefix = inPre
          ? (isStderr ? STREAM_PREFIX.PRE_DOCKER_ERROR : STREAM_PREFIX.PRE_DOCKER_LOG)
          : (isStderr ? STREAM_PREFIX.LOG_ERROR : STREAM_PREFIX.LOG);
        out += logFrames(prefix, [line]);
      }
      enqueue(out);
    };

    const writable = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        try {
          chunks.push(chunk);
          const text = decoder.write(chunk);
          if (isStderr) {
            console.log(`\x1b[31m%s\x1b[0m`, text.endsWith('\n') ? text.slice(0, -1) : text);
          } else {
            console.log(text.endsWith('\n') ? text.slice(0, -1) : text);
          }
          emit(splitter.push(text));
        } catch (e) {
          const error = e as Error;
          console.error("Error processing Docker log chunk:", error);
          enqueue(logFrames(STREAM_PREFIX.LOG_ERROR, [`Error processing Docker log chunk: ${error.message}`]));
        }
        callback();
      },
    });

    const flush = () => emit([...splitter.push(decoder.end()), ...splitter.flush()]);
    return { writable, flush };
  };

  const stdoutSink = makeSink(false);
  const stderrSink = makeSink(true);

  // Docker frames can be split across, or packed into, 'data' events; demuxStream buffers them.
  container.modem.demuxStream(dockerStream, stdoutSink.writable, stderrSink.writable);

  dockerStream.on('end', async () => {
    if (finished) return;
    finished = true;
    try {
      stdoutSink.flush();
      stderrSink.flush();

      console.log("Docker stream ended. Waiting for container to exit...");
      const containerStdout = Buffer.concat(stdoutChunks).toString('utf-8');
      const containerStderr = Buffer.concat(stderrChunks).toString('utf-8');

      let containerStatusCode = await exitCodePromise;
      if (containerStatusCode === null) {
        containerStatusCode = SUCCESS_MARKERS.some(m => containerStdout.includes(m)) ? 0 : 1;
      }
      console.log(`Container exited with status code: ${containerStatusCode}.`);

      const finalResult = await processDockerStreamAndFinalize(
        containerStdout,
        containerStderr,
        containerStatusCode,
        preHostRunResult,
        setupOverallStatus,
        setupError
      );

      const scriptExecutionDuration = parseFloat(((Date.now() - scriptStartTime) / 1000).toFixed(2));
      enqueue(controlFrame(STREAM_PREFIX.RESULT, JSON.stringify({ ...finalResult, scriptExecutionDuration })));
    } catch (e) {
      const error = e as Error;
      console.error("Error in stream 'end' processing or finalization:", error);
      const scriptExecutionDuration = parseFloat(((Date.now() - scriptStartTime) / 1000).toFixed(2));
      const errorResult: ExecutionResult = {
        overallStatus: 'failure',
        error: `Error during final processing: ${error.message}`,
        preHostRun: preHostRunResult,
        preDockerRun: { stdout: Buffer.concat(stdoutChunks).toString('utf-8'), stderr: Buffer.concat(stderrChunks).toString('utf-8'), status: 'failure', error: `Error during final processing: ${error.message}` },
        mainScript: { stdout: '', stderr: '', status: 'failure', error: `Error during final processing: ${error.message}` },
        scriptExecutionDuration,
      };
      enqueue(controlFrame(STREAM_PREFIX.RESULT, JSON.stringify(errorResult)));
    }
    close();
  });

  dockerStream.on('error', (err: Error) => {
    console.error("Docker stream error:", err);
    if (finished) return;
    finished = true;
    const scriptExecutionDuration = parseFloat(((Date.now() - scriptStartTime) / 1000).toFixed(2));
    const errorResult: ExecutionResult = {
      overallStatus: 'failure',
      error: `Docker stream error: ${err.message}`,
      preHostRun: preHostRunResult,
      preDockerRun: { stdout: Buffer.concat(stdoutChunks).toString('utf-8'), stderr: Buffer.concat(stderrChunks).toString('utf-8'), status: 'failure', error: `Docker stream error: ${err.message}` },
      mainScript: { stdout: '', stderr: '', status: 'not_run' },
      scriptExecutionDuration,
    };
    enqueue(controlFrame(STREAM_PREFIX.RESULT, JSON.stringify(errorResult)));
    // close(), not controller.error(): erroring the stream discards the queued RESULT frame,
    // and the client would see a network error instead of the failure details.
    close();
  });
}
