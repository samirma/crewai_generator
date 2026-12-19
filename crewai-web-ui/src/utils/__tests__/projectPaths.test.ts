/**
 * @jest-environment node
 */
import path from 'path';
import { PROJECTS_DIR, WORKSPACE_DIR, isWithin, resolveProjectRoot } from '../projectPaths';

describe('isWithin', () => {
  const base = '/srv/projects/foo';

  it.each([
    [base, true],
    [`${base}/crewai_generated/main.py`, true],
    [`${base}/a/../b`, true],
    ['/srv/projects/foo-bar/secret', false],
    ['/srv/projects', false],
    [`${base}/../../../etc/passwd`, false],
    ['/etc/passwd', false],
  ])('%s → %s', (target, expected) => {
    expect(isWithin(base, target)).toBe(expected);
  });
});

describe('resolveProjectRoot', () => {
  it('uses workspace/ when no project is given', () => {
    expect(resolveProjectRoot(null)).toBe(WORKSPACE_DIR);
    expect(resolveProjectRoot('')).toBe(WORKSPACE_DIR);
  });

  it('re-roots to projects/<name>/ for a valid name', () => {
    expect(resolveProjectRoot('my_proj-1')).toBe(path.join(PROJECTS_DIR, 'my_proj-1'));
  });

  it.each(['..', '.', '../../..', 'a/b', 'a\\b', 'foo bar', '/etc'])('rejects %j', (name) => {
    expect(resolveProjectRoot(name)).toBeNull();
  });
});
