const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { run, stagedDiff, generate, subscriptionEnvironment, resolveCli } = require('../dist/core');

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'commit-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('diff contains staged content only, including initial commits and partial staging', async t => {
  const dir = await temporary(t);
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  await fs.writeFile(path.join(dir, 'example.txt'), 'staged content\n');
  git('add', '.');
  await fs.writeFile(path.join(dir, 'example.txt'), 'unstaged private content\n');
  await fs.writeFile(path.join(dir, 'untracked.txt'), 'untracked content\n');
  const diff = await stagedDiff('git', dir);
  assert.match(diff, /\+staged content/);
  assert.doesNotMatch(diff, /unstaged private|untracked content/);
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Initial');
  assert.equal(await stagedDiff('git', dir), '');
  await fs.writeFile(path.join(dir, 'large.txt'), 'x'.repeat(210000));
  git('add', 'large.txt');
  await assert.rejects(stagedDiff('git', dir), /too large/);
});

test('process runner handles cancellation, timeout, and missing commands', async t => {
  const cwd = await temporary(t);
  const controller = new AbortController();
  const pending = run(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd, signal: controller.signal });
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(pending, /cancelled/);
  await assert.rejects(run(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd, timeout: 100 }), /timed out/);
  await assert.rejects(run(path.join(cwd, 'missing-command'), [], { cwd }), /ENOENT/);
});

test('generation enforces subscription auth, passes diff over stdin, and cleans temporary files', async t => {
  const dir = await temporary(t);
  const cli = path.join(dir, 'fake-codex');
  const log = path.join(dir, 'invocations.jsonl');
  await fs.writeFile(cli, `#!${process.execPath}\nconst fs=require('node:fs');
const args=process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args,cwd:process.cwd(),api:process.env.OPENAI_API_KEY,codexApi:process.env.CODEX_API_KEY})+'\\n');
if(args[0]==='login'){process.stderr.write('Logged in using ChatGPT');}
else { let input='';process.stdin.on('data',s=>input+=s);process.stdin.on('end',()=>{
if(!input.includes('staged fixture')||!input.includes('Conventional Commits'))process.exit(3);
fs.writeFileSync(args[args.indexOf('--output-last-message')+1],'docs: explain setup\\n');});}
`);
  await fs.chmod(cli, 0o755);
  const message = await generate({ cli, diff: 'staged fixture', style: 'conventional', instructions: '', timeout: 3000 });
  assert.equal(message, 'docs: explain setup');
  const calls = (await fs.readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].args.includes('--ignore-user-config'));
  assert.ok(calls[1].args.includes('read-only'));
  const args = calls[1].args;
  for (const [flag, value] of [
    ['--model', 'gpt-6-luna'], ['--effort', 'none'], ['--service-tier', 'fast'],
    ['--enable', 'fast_mode'], ['--verbosity', 'low'], ['--reasoning-summary', 'none'],
    ['--web-search', 'disabled'], ['--disable', 'plugins'],
  ]) assert.equal(args[args.indexOf(flag) + 1], value, flag);
  assert.ok(args.includes('--no-read-memories'));
  assert.ok(args.includes('--no-subagents'));
  assert.equal(calls[1].api, undefined);
  assert.equal(calls[1].codexApi, undefined);
  await assert.rejects(fs.stat(calls[1].cwd), /ENOENT/);
  await fs.writeFile(cli, `#!${process.execPath}\nconsole.error('Logged in using API key');`);
  await assert.rejects(generate({ cli, diff: 'x', style: 'plain', instructions: '', timeout: 3000 }), /ChatGPT subscription login required/);
});

test('API keys are excluded from the child environment', () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-placeholder';
  try { assert.equal(subscriptionEnvironment().OPENAI_API_KEY, undefined); }
  finally { if(previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; }
});

test('CLI discovery handles paths with spaces and preserves explicit paths', async t => {
  const dir = await temporary(t);
  const bin = path.join(dir, 'bin with spaces');
  await fs.mkdir(bin);
  const cli = path.join(bin, 'codex');
  await fs.writeFile(cli, '#!/bin/sh\nexit 0\n');
  await fs.chmod(cli, 0o755);
  const previous = process.env.PATH;
  process.env.PATH = bin;
  try { assert.equal(await resolveCli('codex'), cli); }
  finally { if(previous === undefined) delete process.env.PATH; else process.env.PATH = previous; }
  assert.equal(await resolveCli('/custom/codex'), '/custom/codex');
});
