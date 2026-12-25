# Codex Commit Message

A private VS Code extension that adds a sparkle button to the Source Control toolbar. It generates a commit message from **staged changes only**, then fills the existing Git commit message field. You review the result and commit normally.

## Use

1. Install Codex CLI and sign in using `codex login` with your ChatGPT account.
2. Install the `.vsix` using **Extensions: Install from VSIX...** in VS Code, then reload the window if needed.
3. Open a trusted Git repository and stage the changes you want to commit.
4. Click the sparkle icon in the Source Control toolbar, or run **Codex: Generate Commit Message** from the Command Palette.

The extension uses the saved ChatGPT login and your plan's Codex usage limits. It rejects API-key login and removes API key environment variables for its child process. Model inference runs on OpenAI servers; the staged diff is sent to Codex. It does not automatically stage, commit, or push anything.

If you have multiple repositories, the toolbar's repository is used when supplied by VS Code; otherwise the selected repository is used or you are prompted to choose.

## Generation speed

Generation explicitly uses **GPT-6 Luna**, a model intended for focused summarization tasks, with **reasoning disabled** (`--effort none`) and **Fast mode** (`--service-tier fast`). Output verbosity is low, reasoning summaries are off, and web search, memory reads, subagents, and plugins are disabled for this request. These options apply only to the extension's child process; your regular Codex settings stay unchanged.

Fast mode may consume your subscription allowance faster than Standard. Availability and actual latency depend on your account and server load; this is a low-latency configuration, not a guarantee of the fastest response on every request. If your account no longer supports this model or configuration, generation reports the CLI error instead of silently switching models or billing methods.

## Message format

A focused feature or change produces one concise line:

```text
feat: add CSV export
```

Independent changes produce one line each, separated by a blank line:

```text
feat: add CSV export

fix: preserve the selected theme after restart
```

Related implementation details, tests, and docs are summarized together. Messages have no extra body, bullets, or headings. Custom instructions can override these preferences.

## Settings

- **Codex Commit: Cli Path** (`codexCommit.cliPath`): `codex`, or the full executable path if VS Code cannot find it. The extension searches PATH, common install directories, and NVM installations automatically. Requires Codex CLI 0.180.0 or later (tested with 0.180.0).
- **Codex Commit: Style**: Conventional Commits by default (`feat:`, `fix:`, `docs:`, etc.); plain text is also available.
- **Codex Commit: Instructions**: optional preferences such as language, tone, or subject length.
- **Codex Commit: Timeout Seconds**: 120 by default. You can also cancel from the progress notification.

Codex runs in a temporary empty directory with a read-only sandbox, using `--ignore-user-config` and `--ephemeral`. This keeps project files, rules, and custom model/provider settings out of the generation task. Your configured default model is therefore not used. Authentication still uses Codex's normal credential storage. Temporary output is deleted after the request. The extension does not write prompt/diff logs or add telemetry; Codex and OpenAI account data handling still applies.

Existing commit text requires confirmation before replacement. If you edit the message or change the staged diff while generation runs, the result is discarded and the field is preserved. Diffs over 200 KB are rejected rather than silently truncated; stage a smaller commit. Binary changes are represented by Git's binary-file notice, not binary contents.

For SSH, containers, and WSL, install/authenticate Codex in the environment where the workspace extension runs.

## Develop

```sh
git clone git@github.com:mmendivilg/codex-commit-message.git
cd codex-commit-message
npm ci
npm test
npm run package
```

Open this folder in VS Code and press **F5** to launch a separate Extension Development Host with your current source. The build runs automatically before launch. Use `npm run watch` for continuous compilation while editing.

### Update your installed extension

After editing, run `npm test` and `npm run package`, then install the resulting package:

```sh
code --install-extension codex-commit-message-0.1.2.vsix --force
```

Run **Developer: Reload Window** in your regular VS Code window to load the updated extension. When changing the version with `npm version patch --no-git-tag-version`, use the new version in the VSIX filename. Commit and push your source changes normally; pushing alone does not update the installed extension.

The source is TypeScript; runtime dependencies are Node.js built-ins and VS Code's built-in Git API. `src/git.d.ts` is Microsoft's MIT-licensed Git extension API definition.
