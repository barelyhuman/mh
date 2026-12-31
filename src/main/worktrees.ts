import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export function isGitRepo(dir: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: dir, stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

/** Creates a worktree for a thread and returns its path. */
export async function createWorktree(worktreesDir: string, workspace: string, threadId: string): Promise<string> {
  const path = `${worktreesDir}/${threadId}`
  await exec('git', ['worktree', 'add', path, '-b', `planflow/${threadId}`], { cwd: workspace })
  return path
}

export async function removeWorktree(path: string): Promise<void> {
  try {
    await exec('git', ['worktree', 'remove', '--force', path])
  } catch {
    // Ignore — worktree may already be gone or was never created on disk
  }
}

export interface WorktreeInfo { path: string; branch: string }

export async function listWorktrees(workspace: string): Promise<WorktreeInfo[]> {
  const { stdout } = await exec('git', ['worktree', 'list', '--porcelain'], { cwd: workspace })
  const result: WorktreeInfo[] = []
  let path: string | undefined
  let branch: string | undefined
  for (const line of stdout.split('\n')) {
    if (line.startsWith('worktree ')) { path = line.slice(9); branch = undefined }
    else if (line.startsWith('branch ')) branch = line.slice(7).trim().replace('refs/heads/', '')
    else if (line === '' && path && branch) { result.push({ path, branch }); path = undefined; branch = undefined }
  }
  return result
}
