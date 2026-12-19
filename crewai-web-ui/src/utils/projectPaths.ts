import path from 'path';
import { PROJECT_NAME_RE } from './executionStream';

export const WORKSPACE_DIR = path.join(process.cwd(), '..', 'workspace');
export const PROJECTS_DIR = path.join(process.cwd(), '..', 'projects');

/** True when `target` is `base` itself or lies inside it (no sibling-prefix matches). */
export function isWithin(base: string, target: string): boolean {
  const rel = path.relative(path.resolve(base), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Host directory that plays the role of /workspace: `workspace/` when no project is
 * given, `projects/<name>/` otherwise. Returns null for a name outside PROJECT_NAME_RE,
 * so a query param can never re-root a route outside projects/.
 */
export function resolveProjectRoot(projectName: string | null | undefined): string | null {
  if (!projectName) return WORKSPACE_DIR;
  if (!PROJECT_NAME_RE.test(projectName)) return null;
  return path.join(PROJECTS_DIR, projectName);
}
