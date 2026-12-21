import * as vscode from 'vscode';
import { basename } from 'node:path';
import type { API, GitExtension, Repository } from './git';
import { generate, stagedDiff } from './core';

let running = false;
const controllers = new Set<AbortController>();

async function selectRepository(api: API, context: unknown): Promise<Repository | undefined> {
  const root = (context as { rootUri?: vscode.Uri } | undefined)?.rootUri;
  const direct = root && api.repositories.find(repo => repo.rootUri.toString() === root.toString());
  if (direct) return direct;
  if (api.repositories.length === 1) return api.repositories[0];
  const selected = api.repositories.filter(repo => repo.ui.selected);
  if (selected.length === 1) return selected[0];
  const pick = await vscode.window.showQuickPick(api.repositories.map(repo => ({
    label: basename(repo.rootUri.fsPath), description: repo.rootUri.fsPath, repo,
  })), { placeHolder: 'Select the repository for this commit message' });
  return pick?.repo;
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand('codexCommit.generate', async (source?: unknown) => {
    if (running || !vscode.workspace.isTrusted) return;
    running = true;
    await vscode.commands.executeCommand('setContext', 'codexCommit.busy', true);
    try {
      const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
      if (!extension) throw new Error('Enable the built-in Git extension first.');
      const api = (await extension.activate()).getAPI(1);
      if (!api.repositories.length) throw new Error('Open a Git repository first.');
      const repo = await selectRepository(api, source);
      if (!repo) return;
      const originalMessage = repo.inputBox.value;
      if (originalMessage.trim()) {
        const choice = await vscode.window.showWarningMessage('Replace the existing commit message with a generated message?', { modal: true }, 'Replace');
        if (choice !== 'Replace') return;
      }
      const config = vscode.workspace.getConfiguration('codexCommit', repo.rootUri);
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification, title: 'Codex: Generating commit message', cancellable: true,
      }, async (_progress, token) => {
        const controller = new AbortController();
        controllers.add(controller);
        const listener = token.onCancellationRequested(() => controller.abort());
        if (token.isCancellationRequested) controller.abort();
        try {
          const diff = await stagedDiff(api.git.path, repo.rootUri.fsPath, controller.signal);
          if (!diff.trim()) { void vscode.window.showInformationMessage('Stage some changes before generating a commit message.'); return; }
          const message = await generate({
            cli: config.get<string>('cliPath', 'codex'), diff,
            style: config.get<string>('style', 'conventional'), instructions: config.get<string>('instructions', ''),
            timeout: Math.max(15, Math.min(600, config.get<number>('timeoutSeconds', 120))) * 1000,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (await stagedDiff(api.git.path, repo.rootUri.fsPath, controller.signal) !== diff) {
            throw new Error('Staged changes changed during generation. Generate again for the current staged changes.');
          }
          if (repo.inputBox.value !== originalMessage) {
            throw new Error('Your commit message changed during generation. It has been preserved; generate again when ready.');
          }
          repo.inputBox.value = message;
        } finally { listener.dispose(); controllers.delete(controller); }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('Generation cancelled.')) {
        void vscode.window.showErrorMessage(`Codex Commit: ${message.includes('ENOENT') ? 'Codex CLI was not found. Set Codex Commit: Cli Path to its absolute executable path.' : message}`);
      }
    } finally {
      running = false;
      await vscode.commands.executeCommand('setContext', 'codexCommit.busy', false);
    }
  }));
}

export function deactivate(): void { for (const controller of controllers) controller.abort(); }
