import { NextResponse } from 'next/server';
import { executePythonScript } from './docker.service';
import { createSafeEnqueue, streamDockerLogsToController } from './stream.service';
import { ExecutionResult } from './types';
import { PROJECT_NAME_RE, STREAM_PREFIX, controlFrame } from '../../../utils/executionStream';

const SCRIPT_NAME_RE = /^[a-zA-Z0-9_.-]+$/;

export async function POST(req: Request) {
  const scriptStartTime = Date.now(); // Record start time before execution setup

  let projectName: string | undefined;
  let scriptName: string | undefined;
  try {
    const body = await req.json();
    projectName = body.projectName;
    scriptName = body.scriptName;
  } catch {
    // Empty or invalid body: run the default workspace with the default script.
  }

  // projectName becomes part of a host path and of the container name that /api/stop matches on.
  if (projectName !== undefined && (typeof projectName !== 'string' || !PROJECT_NAME_RE.test(projectName))) {
    return NextResponse.json({ error: 'Invalid project name' }, { status: 400 });
  }
  if (scriptName !== undefined && (typeof scriptName !== 'string' || !SCRIPT_NAME_RE.test(scriptName))) {
    return NextResponse.json({ error: 'Invalid script name' }, { status: 400 });
  }

  const readableStream = new ReadableStream({
    async start(controller) {
      const enqueue = createSafeEnqueue(controller);
      const close = () => {
        try { controller.close(); } catch { /* already closed or cancelled */ }
      };
      try {
        console.log(`Received script for execution. Project: ${projectName || 'default (workspace)'}. Script: ${scriptName || 'default'}. Setting up Docker container and stream...`);
        // Pass controller to executePythonScript to stream build logs
        const setupResult = await executePythonScript(controller, projectName, scriptName);

        // If setup failed (e.g., pre-host, docker build, container creation failed)
        if (setupResult.overallStatus === 'failure' || !setupResult.container || !setupResult.stream) {
          console.error("Failed to setup Docker execution:", setupResult.error);
          const scriptEndTime = Date.now();
          const scriptExecutionDuration = parseFloat(((scriptEndTime - scriptStartTime) / 1000).toFixed(2));
          const finalErrorResult: ExecutionResult = {
            preHostRun: setupResult.preHostRunResult,
            // preDockerRun and mainScript might not have been attempted, initialize them
            preDockerRun: { stdout: '', stderr: '', status: 'not_run', error: setupResult.error ? "Skipped due to setup failure" : undefined },
            mainScript: { stdout: '', stderr: '', status: 'not_run', error: setupResult.error ? "Skipped due to setup failure" : undefined },
            overallStatus: 'failure',
            error: setupResult.error || "Unknown error during setup phase.",
            scriptExecutionDuration: scriptExecutionDuration, // Add duration to error responses too
          };

          enqueue(controlFrame(STREAM_PREFIX.RESULT, JSON.stringify(finalErrorResult)));
          close();
          return;
        }

        console.log("Docker setup successful. Starting to stream logs and process final result...");

        const {
          container,
          stream: dockerStream,
          preHostRunResult,
          overallStatus: setupOverallStatus,
          error: setupError,
          dockerCommand: retrievedDockerCommand,
          containerId
        } = setupResult;

        if (containerId) {
          // Leading newline: never glued onto a preceding partial line.
          enqueue(controlFrame(STREAM_PREFIX.CONTAINER_ID, containerId));
        }

        // dockerStream and container are asserted non-null by the check above
        streamDockerLogsToController(
          controller,
          dockerStream!,
          container!,
          preHostRunResult,
          setupOverallStatus,
          setupError,
          retrievedDockerCommand,
          scriptStartTime
        );

      } catch (error) {
        const err = error as Error;
        // This catches errors in the POST handler's initial setup,
        // or if executePythonScript itself throws before returning (should be caught internally by it)
        console.error("Critical Error in /api/execute POST handler:", err);
        const errorResult: ExecutionResult = {
          overallStatus: 'failure',
          error: err.message || "An unknown error occurred in the API endpoint."
        };
        enqueue(controlFrame(STREAM_PREFIX.RESULT, JSON.stringify(errorResult)));
        close();
      }
    }
  });

  return new NextResponse(readableStream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff', // Important for security with text/plain
    }
  });
}
