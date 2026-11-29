# Go7 Workhorse

A native desktop shell for coding agents. Each vendor stays its own process. This app is the window, the project, the chats, the `/` palette, and the permission bar.

This repository is public. Ship production code, tests, and docs a stranger
may read. Do not add operator Bibles, studio memory, or working papers here.
`docs/FEATURES.md` is the public inventory.

## Shape

- **A project is a named container.** Create it with a name only. Folders and other references are optional links, added later.
- **Chats belong to a project.** Rename, archive, delete, or drag a chat onto another project. Archived chats stay on that project until unarchived.
- **A chat starts, then you pick the model.** The composer menu holds vendor, model (for example Grok 4.7 or GPT-5.6-Sol), and brain effort. A vendor client such as the Grok Build CLI or Codex CLI is not a model. Do not put a brain picker in front of New chat.
- **Tools** (Figma, GitHub, and so on) attach to a runtime. They are not extra tabs.
- Permissions are one inbox. Each click is translated to that vendor’s own protocol later.
- **Settings holds Profile, connected LLMs, skills, workshop, bot knowledge, routing, learning, usage, watch.** Usage is not a top-level sidebar item. Adapters call `recordUsage`. Do not invent tokens for preview chats.
- Do not merge subscriptions, context, or sandboxes across vendors.

## Layout

```
electron/     desktop process (window, folder picker, persistence)
src/lib/      types, store, commands, provider catalog
src/ui/       the shell
src/styles/   design tokens and layout
```

## Rules

- Keep the UI learnable: few files, plain names, no extra frameworks.
- Adapters live behind `src/lib/providers.ts`. Do not call vendor CLIs from React components.
- Grok (through the Grok Build CLI), Codex, Claude, and Cursor are live ACP adapters (Electron main only). Client/runtime identity and model identity stay separate. Custom is live HTTP from a pasted Anthropic/OpenAI-compatible URL and key. Never invent a login. Cursor usage is two pools (Composer/Cursor Grok vs Other Models). Do not fold Cursor into Grok. Custom HTTP includes a Grok Bot preset on 127.0.0.1:8787, model `grok-bot` — not ACP Grok (`grok-4.7`). Auto must not allocate grok-bot as an orchestration or builder worker; it may call, analyze, and dispatch. Naming Grok or `grok-4.7` executes the Grok ACP vendor. Its weekly leftover reads `grok-bot-leftover.json` into that bot’s custom plan slot only. Workhorse never writes that file.
- Do not detect, launch, or meter the Antigravity CLI (`agy`). That Google login is not a desk vendor. Gemini API stays a custom HTTP bot, separate from Grok, Claude, Codex, and Cursor.
- **Workhorse Link** is how an outside runtime talks to this desk: capabilities, capacity, chats, read, ask, delegate. Connect Grok is `grok mcp add` (TUI). Connect Cursor writes `~/.cursor/mcp.json` (no `mcp add`). Connect Grok Bot is the same launch plus a one-shot paste; Grok Bot must persist it off the remote box. Workhorse owns that shim on Mac and Windows. Do not rebind the desk bridge. Connecting Link is not adding that app as a vendor.
- Apple-like means space, hairlines, and short motion — not decoration.

## Working rules

More than one agent works this repo at once. Each rule below is here because
breaking it cost real time.

- **Never leave work uncommitted.** Commit to a branch when you stop. A dozen
  modified files in a shared checkout is invisible to everyone else, blocks
  branch switching, and is one careless command from gone.
- **Check for a version collision before you ship.** Two people cut releases
  from this repo. Before you bump `package.json`, merge a `chore(main): release`
  PR, tag, or tell someone a version is new, fetch `official/main` and confirm
  that tag and GitHub release do not already exist. 0.6.3 shipped while another
  desk was still treating it as uncut. The next unused patch is the one to use.
- **One tree per agent.** Take a `git worktree` or a clone, and give it its own
  `npm ci`. Never symlink `node_modules` from another tree: `npm ci` follows the
  link and empties the tree it points at.
- **Never `git stash` in a worktree.** Every worktree of a clone shares one
  stash, so `git stash pop` takes whichever tree stashed last. Two agents
  swapped half-finished work that way. Commit to your branch instead.
- **Stage what you changed.** `git add -A` in a shared checkout sweeps up other
  people's work and stray files. It is how a `node_modules` symlink reached the
  repo.
- **Rebase, never force.** Your base is probably behind. `git rebase origin/main`
  merges three ways and keeps both sides; a force push does not.
- **Tests must not read the machine they run on.** Inject `existsSync`/`readdir`,
  or assert against `ROOT`. Never a home directory, and never a bare `/opt/...`
  path — those pass on one laptop and fail on every other machine.
- **Green locally is not green.** The suite runs on Windows and macOS in CI.
  `path.join` gives backslashes on one of them, and `node.exe` is tried before
  `node`. Say which platform a test means.
- **Check the artifact, not the exit code.** A build can exit 0 and ship a
  hollow app. Count what should be inside before you install or publish.
- **A test must not hang.** `--test-timeout` and the CI Test step limit stay.
  A step that can sit for half an hour is not a test.
- **Typing must not journal the whole desk on each key.** Drafts stay local
  until send, leave, or Escape.

## Try and ship

Two mechanical passes. Do not mix them.

**Try** — judge this tree in a live window. `npm run try:dry` prints the dest.
`npm run try` packs a development desk and opens **Go7 Workhorse Dev**. It
never writes `/Applications/Go7 Workhorse.app` and never uses the production
userData directory (`Go7 Workhorse`). Hand-run Release installers (workflow
dispatch) are also try: they attach to the run and cut no version. Local try packs sign with a local Apple Development or Go7 Workhorse Dev certificate when present (for stable macOS permissions) and fall back to ad-hoc. Ad-hoc signing is allowed only for the Dev app.

**Ship** — put what is already on `main` onto the production app. Pull latest
`main`. Merge only the open `chore(main): release …` pull request if one
exists. Wait for both signed installers. Install that one build (`npm run`
does not ship). Ship takes every commit on `main` since the last tag,
including other agents' already-merged work. Do not cherry-pick. Do not skip
someone else's merged commit because it is not yours.
