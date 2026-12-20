const assert = require('node:assert/strict');
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

exports.run = async () => {
  const extension = vscode.extensions.getExtension('personal-dev-tools.codex-commit-message');
  assert.ok(extension, 'development extension is registered');
  await extension.activate();
  const api = (await vscode.extensions.getExtension('vscode.git').activate()).getAPI(1);
  const root = vscode.workspace.workspaceFolders[0].uri;
  let repo;
  for (let i = 0; i < 100; i++) {
    repo = api.repositories.find(r => r.rootUri.fsPath === root.fsPath);
    if (repo) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(repo, 'Git API discovers the fixture repository');
  const config = vscode.workspace.getConfiguration('codexCommit');
  const cli = process.env.CODEX_COMMIT_TEST_CLI;
  assert.ok(cli, 'live Codex executable supplied');
  await config.update('cliPath', cli, vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand('codexCommit.generate', { rootUri: root });
  assert.ok(repo.inputBox.value.trim(), 'real subscription generation fills Git input');
  assert.match(repo.inputBox.value, /install|setup|readme|document/i);
  const results = [{ test: 'live subscription generation fills actual Git input', passed: true, message: repo.inputBox.value }];
  const fake = path.join(root.fsPath, 'fake-codex');
  await fs.writeFile(fake, `#!${process.env.CODEX_COMMIT_TEST_NODE}\nconst fs=require('node:fs');const a=process.argv.slice(2);if(a[0]==='login'){console.error('Logged in using ChatGPT');}else{process.stdin.resume();process.stdin.on('end',()=>setTimeout(()=>fs.writeFileSync(a[a.indexOf('--output-last-message')+1],'docs: explain installation'),600));}`);
  await fs.chmod(fake, 0o755);
  await config.update('cliPath', fake, vscode.ConfigurationTarget.Global);
  repo.inputBox.value = '';
  const pending = vscode.commands.executeCommand('codexCommit.generate', { rootUri: root });
  setTimeout(() => { repo.inputBox.value = 'User typed message'; }, 250);
  await pending;
  assert.equal(repo.inputBox.value, 'User typed message', 'concurrent user edit is preserved');
  results.push({ test: 'concurrent user edit is preserved', passed: true });
  repo.inputBox.value = '';
  const changed = vscode.commands.executeCommand('codexCommit.generate', { rootUri: root });
  setTimeout(() => {
    execFileSync('git', ['rm', '--cached', 'README.md'], { cwd: root.fsPath });
  }, 250);
  await changed;
  assert.equal(repo.inputBox.value, '', 'changed staged content discards stale result');
  results.push({ test: 'changed staged content discards stale result', passed: true });
  await vscode.commands.executeCommand('codexCommit.generate', { rootUri: root });
  assert.equal(repo.inputBox.value, '', 'empty index does not generate');
  results.push({ test: 'empty index does not generate', passed: true });
  await fs.writeFile(process.env.CODEX_COMMIT_TEST_RESULT, JSON.stringify(results, null, 2));
};
