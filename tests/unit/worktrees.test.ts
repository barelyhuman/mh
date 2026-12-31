import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createWorktree, isGitRepo, listWorktrees, removeWorktree } from '../../src/main/worktrees'
import { folder } from './support'

function initGitRepo(dir: string): void {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 'test@test.com'], { cwd: dir, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'pipe' })
  writeFileSync(join(dir, 'README.md'), 'hello')
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'pipe' })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'pipe' })
}

describe('worktrees', () => {
  it('isGitRepo returns true for a git repo', () => {
    const dir = folder()
    initGitRepo(dir)
    expect(isGitRepo(dir)).toBe(true)
  })

  it('isGitRepo returns false for a plain folder', () => {
    const dir = folder()
    expect(isGitRepo(dir)).toBe(false)
  })

  it('createWorktree creates a worktree and returns its path', async () => {
    const workspace = folder()
    const wtDir = folder()
    initGitRepo(workspace)
    const threadId = 'abc123def456789012345678901234ab'
    const wtPath = await createWorktree(wtDir, workspace, threadId)
    expect(wtPath).toBe(`${wtDir}/${threadId}`)
    // The worktree should be a git repo itself.
    expect(isGitRepo(wtPath)).toBe(true)
  })

  it('removeWorktree removes a worktree', async () => {
    const workspace = folder()
    const wtDir = folder()
    initGitRepo(workspace)
    const threadId = 'abc123def456789012345678901234cd'
    const wtPath = await createWorktree(wtDir, workspace, threadId)
    await expect(removeWorktree(wtPath)).resolves.toBeUndefined()
  })

  it('removeWorktree does not throw for a missing path', async () => {
    await expect(removeWorktree('/nonexistent/path/xyz')).resolves.toBeUndefined()
  })

  it('listWorktrees lists the main and created worktrees', async () => {
    const workspace = folder()
    const wtDir = folder()
    initGitRepo(workspace)
    const threadId = 'abc123def456789012345678901234ef'
    await createWorktree(wtDir, workspace, threadId)
    const list = await listWorktrees(workspace)
    expect(list.some((w) => w.branch === `planflow/${threadId}`)).toBe(true)
  })
})
