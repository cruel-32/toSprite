import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, chmod, readdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'

const run = promisify(execFile)
const bash = process.env.BASH_PATH || (process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash')
const slash = value => value.replaceAll('\\', '/')

test('deployment archives the exact commit while preserving dirty server files, env and volume project', async () => {
  await mkdir('tmp', { recursive: true })
  const root = await mkdtemp(path.resolve('tmp', 'deploy-test-'))
  const repo = path.join(root, 'toSprite'), bin = path.join(root, 'bin')
  await mkdir(repo); await mkdir(bin)
  const git = (...args) => run('git', ['-C', repo, ...args])
  await git('init')
  await git('config', 'user.name', 'Deployment Test')
  await git('config', 'user.email', 'deploy-test@example.invalid')
  await git('config', 'core.autocrlf', 'false')
  await writeFile(path.join(repo, 'Dockerfile'), 'committed build\n')
  await writeFile(path.join(repo, 'docker-compose.yml'), 'services: {}\n')
  await git('add', '.')
  await git('commit', '-m', 'fixture')
  const revision = (await git('rev-parse', 'HEAD')).stdout.trim()
  await writeFile(path.join(repo, 'Dockerfile'), 'server-only fix\n')
  await writeFile(path.join(repo, '.env'), 'MCP_API_KEY=preserved-secret\n')
  const docker = path.join(bin, 'docker')
  await writeFile(docker, '#!/usr/bin/env bash\nset -eu\nprintf "%s\\n" "$*" >> "$TEST_DOCKER_LOG"\nif [[ " $* " == *" build "* || " $* " == *" build " ]]; then\n  if [[ "${TEST_FAIL_BUILD:-0}" == 1 ]]; then exit 9; fi\nfi\n')
  await chmod(docker, 0o755)
  const log = path.join(root, 'docker.log'), releases = path.join(root, 'releases')
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, TEST_DOCKER_LOG: slash(log), DEPLOY_RELEASE_ROOT: slash(releases), COMPOSE_PROJECT_NAME: 'tosprite' }
  await run(bash, [slash(path.resolve('scripts/deploy.sh')), slash(repo), revision], { env })
  assert.equal(await readFile(path.join(repo, 'Dockerfile'), 'utf8'), 'server-only fix\n')
  assert.equal(await readFile(path.join(repo, '.env'), 'utf8'), 'MCP_API_KEY=preserved-secret\n')
  const release = (await readdir(releases)).find(name => name.startsWith(revision.slice(0, 12)))
  assert.equal(await readFile(path.join(releases, release, 'Dockerfile'), 'utf8'), 'committed build\n')
  const commands = await readFile(log, 'utf8')
  assert.ok(commands.includes('--project-name tosprite'))
  assert.ok(commands.includes('--env-file'))
  assert.ok(commands.includes('up --detach --no-build --wait'))
  await writeFile(log, '')
  await assert.rejects(run(bash, [slash(path.resolve('scripts/deploy.sh')), slash(repo), revision], { env: { ...env, TEST_FAIL_BUILD: '1' } }))
  assert.ok(!(await readFile(log, 'utf8')).includes(' up '), 'Build failures must not recreate containers')
})
