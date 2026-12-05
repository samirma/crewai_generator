import { NextResponse } from 'next/server';
import { execFile } from 'child_process';
import util from 'util';
import { PROJECT_NAME_RE, isProjectContainerName } from '@/utils/executionStream';

const execFileAsync = util.promisify(execFile);

// Docker container IDs and names.
const CONTAINER_REF_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

/** IDs of running `python-runner-<projectName>-<timestamp>` containers. */
async function findProjectContainers(projectName: string): Promise<string[]> {
    const { stdout } = await execFileAsync('docker', [
        'ps', '--no-trunc',
        '--filter', `name=python-runner-${projectName}-`,
        '--format', '{{.ID}} {{.Names}}',
    ]);
    // Docker's name filter is a substring match ("foo-" also matches "foo-bar-..."), so check exactly.
    return stdout
        .split('\n')
        .map(line => line.trim().split(/\s+/))
        .filter(([id, name]) => id && name && isProjectContainerName(name, projectName))
        .map(([id]) => id);
}

async function removeContainers(ids: string[]): Promise<void> {
    console.log(`Attempting to stop container(s): ${ids.join(', ')}`);
    // Force kill and remove immediately. Arguments are passed without a shell.
    await execFileAsync('docker', ['rm', '-f', ...ids]);
    console.log(`Container(s) ${ids.join(', ')} stopped/removed.`);
}

function failure(error: unknown) {
    console.error("Error stopping container:", error);
    const stderr = (error as { stderr?: string }).stderr?.trim();
    return NextResponse.json(
        { error: stderr ? `Failed to stop container: ${stderr}` : "Failed to stop container" },
        { status: 500 }
    );
}

/**
 * POST /api/stop  { containerId?, projectName? }
 * Force-removes the given container. With projectName (alone, or when removing the given
 * container fails, e.g. a stale ID), removes every running execution container of that project.
 */
export async function POST(req: Request) {
    let body: { containerId?: unknown; projectName?: unknown };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const { containerId, projectName } = body;
    const hasContainerId = containerId !== undefined && containerId !== null;
    const hasProjectName = projectName !== undefined && projectName !== null;

    if (hasContainerId && (typeof containerId !== 'string' || !CONTAINER_REF_RE.test(containerId))) {
        return NextResponse.json({ error: "Invalid container ID" }, { status: 400 });
    }
    if (hasProjectName && (typeof projectName !== 'string' || !PROJECT_NAME_RE.test(projectName))) {
        return NextResponse.json({ error: "Invalid project name" }, { status: 400 });
    }
    if (!hasContainerId && !hasProjectName) {
        return NextResponse.json({ error: "containerId or projectName is required" }, { status: 400 });
    }

    if (hasContainerId) {
        try {
            await removeContainers([containerId as string]);
            return NextResponse.json({ message: "Container stopped successfully", removed: [containerId] });
        } catch (error) {
            if (!hasProjectName) return failure(error);
            console.warn(`Removing container ${containerId} failed; falling back to project '${projectName}'.`);
        }
    }

    try {
        const ids = await findProjectContainers(projectName as string);
        if (ids.length === 0) {
            return NextResponse.json(
                { error: `No running container found for project '${projectName}'`, removed: [] },
                { status: 404 }
            );
        }
        await removeContainers(ids);
        return NextResponse.json({ message: "Container stopped successfully", removed: ids });
    } catch (error) {
        return failure(error);
    }
}
