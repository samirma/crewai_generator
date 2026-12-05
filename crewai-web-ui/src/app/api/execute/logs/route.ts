import Docker from 'dockerode';
import { NextResponse } from 'next/server';
import { createSafeEnqueue, streamDockerLogsToController } from '../stream.service';
import { PROJECT_NAME_RE, STREAM_PREFIX, controlFrame, parseRunnerContainerName } from '../../../../utils/executionStream';

const CONTAINER_ID_RE = /^[a-fA-F0-9]{12,64}$/;

/**
 * GET /api/execute/logs?containerId=<id> | ?project=<name>
 *
 * Follows (`docker logs -f`, from the start) a running `python-runner-<project>-<ts>` container
 * and streams it with the same prefixes as POST /api/execute, ending with a `RESULT:` frame.
 * Used by ExecutionContext to reattach to a run after a page reload.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const containerIdParam = searchParams.get('containerId');
  const project = searchParams.get('project');

  if (containerIdParam && !CONTAINER_ID_RE.test(containerIdParam)) {
    return NextResponse.json({ error: 'Invalid container ID' }, { status: 400 });
  }
  if (!containerIdParam && (!project || !PROJECT_NAME_RE.test(project))) {
    return NextResponse.json({ error: 'A valid containerId or project is required' }, { status: 400 });
  }

  const docker = new Docker();
  try {
    let id = containerIdParam;
    if (!id) {
      const running = await docker.listContainers({ filters: { name: [`python-runner-${project}-`] } });
      const match = running
        .filter(c => c.Names.some(n => parseRunnerContainerName(n)?.projectName === project))
        .sort((a, b) => b.Created - a.Created)[0];
      if (!match) {
        return NextResponse.json({ error: `No running container for project '${project}'` }, { status: 404 });
      }
      id = match.Id;
    }

    const container = docker.getContainer(id);
    let info: Docker.ContainerInspectInfo;
    try {
      info = await container.inspect();
    } catch {
      return NextResponse.json({ error: 'Container not found' }, { status: 404 });
    }

    const parsed = parseRunnerContainerName(info.Name);
    if (!parsed) {
      return NextResponse.json({ error: 'Not an execution container' }, { status: 403 });
    }
    if (project && parsed.projectName !== project) {
      return NextResponse.json({ error: 'Container belongs to another project' }, { status: 404 });
    }
    if (!info.State.Running) {
      return NextResponse.json({ error: 'Container is not running' }, { status: 409 });
    }

    const logStream = await container.logs({ follow: true, stdout: true, stderr: true });
    const startedAt = parsed.startedAt || Date.parse(info.State.StartedAt) || Date.now();

    const body = new ReadableStream({
      start(controller) {
        createSafeEnqueue(controller)(controlFrame(STREAM_PREFIX.CONTAINER_ID, info.Id));
        streamDockerLogsToController(
          controller,
          logStream,
          container,
          { stdout: '', stderr: '', status: 'not_run' }, // the host pre-run belonged to the original request
          'success',
          undefined,
          undefined,
          startedAt
        );
      },
      cancel() {
        // Client went away: stop following, but leave the container running.
        (logStream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
      },
    });

    return new NextResponse(body, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Error following container logs:', error);
    return NextResponse.json({ error: 'Failed to follow container logs' }, { status: 500 });
  }
}
