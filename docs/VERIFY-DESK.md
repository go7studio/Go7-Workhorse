# Verifying a change to the desk

Start with the job someone is trying to finish. Write down the visible result,
the effect that proves it happened and what should survive a restart. A button
label or a successful bridge reply alone cannot establish all three.

## Repeatable checks

Use a clean checkout with its own dependencies. Record the commit, build
channel, OS, Node version, window size, focus, power state and fixture size.
Keep profiles, private traces and recordings outside the repository.

| Check | How to run | Evidence |
| --- | --- | --- |
| Deterministic effects | `node --import tsx --test --test-concurrency=1 --test-timeout=120000 test/desk-effects.test.ts test/context-window-choice.test.ts test/pane-page.test.ts test/process-hygiene.test.ts test/workshop-rail.test.ts test/support-surfaces.test.ts` | Queue ordering and release, one-shot commands, ACP requests, browser teardown, tab state, search results and child exits |
| Synthetic workload | `node --import tsx test/desk-soak.ts > desk-soak.json` | Five raw repeats at two sizes. Real local Node children and in-memory ACP peers. No vendor calls |
| Packaged Windows Dev | Run the PowerShell example below | A timeline of tab operations, DOM state, listener count and per-process samples |
| Full regression | `npm run build` then `npm test` | Check type errors, test counts, skips, timeouts and remaining TODOs. CI runs the suite on Windows, macOS and Linux |

### Installed desk

Use the Dev build from the revision under test. Select an idle test chat with no
open panes. Leave the desk alone during the check. Use PowerShell 7 and choose
an unused report path. The script checks the installation, listener PID,
executable and window title. It refuses a pre-existing pane. It never needs a
token in a command line.

```powershell
./scripts/verify-desk.ps1 -OutputPath ./tabs.json -Cycles 5 -Tabs 12
./scripts/verify-desk.ps1 -OutputPath ./hardware.json -Cycles 10 -Tabs 24 -Hardware -CoolDownSeconds 30
```

Use `-Settings` to open all nine settings sections and check which tab was
selected, whether content and Back were rendered, rejection of a nonexistent
section and return to the same chat. It leaves the last section preference
on Watch. A 100 ms sampling interval makes this a functional check, not a
paint-time measurement.

An optional `-OtherChat` takes a second idle test chat's exact ID. This exercises
a real selection change with three open start pages. It should restore the first
chat. As with manual navigation, leaving a chat can flush its draft. Use chats
intended for verification. Do not use a busy desk for this test.

The authenticated `browser-add` probe on Dev runs the same open, select and
close functions used by the tab strip. It checks the committed React tree,
including tab order and selection, Browser pressed state, the address field,
add and close controls, keyboard ownership and whether a full strip reveals the
active tab. The check permits a bounded exit animation. It cannot prove hit
testing, keyboard event dispatch or an actual frame reaching the monitor.

When recording an occluded Dev window, a `browser-add` request with name
`probe` and message `record` allows Chromium to paint in the background for
20 seconds. This does not start a recorder. Capture only the Dev window and
inspect the recording for movement, clipping, focus changes and the final
state. Recordings can contain private content. Exclude capture and its entire
20-second interval from measurements. Check the sidebar version and the
installed package separately.

For a minimized Windows run, launch the installed Dev quietly with
`WORKHORSE_QUIET=1` and `WORKHORSE_DEV_CAPTURE_DIR` pointing to an empty private
absolute directory. Use the same authorized Dev probe with `record`, create
an empty `frame.request` there locally and call `record-frame` within five
seconds. Compare its PID, window handle and title with the minimized Dev
window. Move the resulting `frame.png` before requesting another. No file
path or image is returned by the bridge. Each accepted frame renews the
20-second wake interval. Send `record-end` in a finally block and check
that normal throttling resumed. Restoring or focusing the window ends the
session. Reject blank or frozen footage. These frames show Chromium's
rendered page, and cannot establish native focus, pointer targeting,
system dialogs, or delivery to a physical screen.

### What stays open after the answer

```powershell
./scripts/observe-desk.ps1 -OutputPath ./idle.json -Seconds 360 -IntervalSeconds 10
./scripts/observe-desk.ps1 -OutputPath ./shutdown.json -Seconds 150 -IntervalSeconds 5
```

The observer follows the installed Windows Dev listener and its descendants.
It never closes anything. Sample a fixed idle chat, then repeat with tools
enabled. For the shutdown trial, let the first two samples finish before an
ordinary window close. Compare the same process identities at 5, 30 and
120 seconds after observed exit, including any still alive after losing
a parent. A new Dev launch is outside the tracked tree. Group the CLI with
its helpers before calculating cost. The tab script by itself only samples
executables with the desk path.

Logs contain local process names, IDs and counters. Keep them private.
A nonzero missedReads count indicates partial sampling. Match PID and start
time, inspect gaps and repeat if a required observation is missing. Polling
can miss short-lived processes or descendants created and detached between
samples. On a long run use a wider interval to reduce observer overhead.

### Compare an idle mission with a quiet chat

A completed mission can still be expensive while every worker is idle.
Use one parent with two completed workers, a second completed mission
and two ordinary chats. Confirm no runtime is active. Keep the window in
one visibility state and allow any recording interval to end before timing.

1. Alternate mission A, chat A, mission A, chat B, mission B, chat A.
   Use the exact IDs and the fast select-chat command. Wait two seconds
   after each switch and check the current chat and completed worker counts.
2. Record the renderer's process CPU time over eight seconds on each view.
   Divide the CPU seconds by actual elapsed seconds to express logical cores.
   Use process creation times to detect replacement. Keep DOM counts and
   visibility alongside the samples. A flat DOM can hide a render loop.
3. Stay on mission A for six minutes. Compare the observer logs with a
   matching run on the reference build. Include the whole desk, renderer
   and helpers separately. Confirm worker states and usage stay unchanged.
4. Repeat with a single mode, stacked crew modes, removing the last chip
   and returning to a different draft. Check the width transition and
   keyboard focus. Repeat with the window visible before generalizing
   a result measured while the page was hidden.

### Reading a run

- `commitMs` covers the synchronous action and the probe's layout reads.
  `roundTripMs` includes local HTTP, IPC and the client. `settledMs` includes
  retries at 80 ms intervals for a closing pane. A chat switch includes the
  existing 40 ms sampling timer, which can be throttled in the background.
- Match each process by PID and start time. Sum private bytes for the desk.
  Shared pages can appear in more than one working set. Divide the CPU-time
  difference by elapsed wall time and logical processor count for machine
  share. Discard intervals with changed membership or report churn separately.
- Hardware mode samples cumulative Windows transfer counters, including pipe
  traffic. These do not measure physical disk writes. The largest sampled GPU
  engine value is a snapshot. Zero does not rule out bursts. Check the engine
  count for missing counters. External vendor processes are outside this list.
- Compare a fixed history with a separate growing-history workload. Report the
  first, peak, repeated closed and cooled samples. A high-water mark alone
  cannot diagnose a leak. Investigate increasing retained objects, listeners,
  resources or closed-state memory across several runs.
- The synthetic workload times normalization, indexing, two searches, roster
  projection and preparing save data in memory. It uses identity hooks for
  attachment and secret processing. Disk durability, rendering and model
  inference require independent checks. The real child fixture measures host
  teardown separately from exit observation. Compare queue keys, live slots,
  PIDs, process trees and restored session identity independently.
- Use the same machine and visibility state for before and after. Alternate
  builds where possible. Keep at least five repetitions and report the median,
  upper tail, failures and raw data. Do not turn a noisy timing delta into a
  CI threshold. Use the work-count budgets in [Performance](PERFORMANCE.md).

## Review checklist for a feature

The following checks include scenarios which still require independent
interaction and persistence tests. A green tab run does not cover them.

| Task | Visible result | Independent proof and failure case |
| --- | --- | --- |
| Create, rename, move, archive and restore a chat | Correct sidebar row and project, one selection | Read the owning project and reopen after a save. A refused move leaves the old owner intact |
| Type, switch twice, reopen and send | Same draft, caret and attachments, one user turn | Compare draft storage and one outbound request. A remount must never resend a delivered Enter |
| Change model, effort, context or sandbox | Show requested and confirmed choices separately when they differ | Inspect launch options or ACP traffic and the restored choice. Exercise A → B → A, delayed acknowledgment, unsupported choices and rejection |
| Read older messages while output streams | First visible turn stays anchored. Latest returns to the tail | Track the turn ID and offset through image loads, changes to the composer height and older history loading |
| Approve, deny or stop | Only the relevant chat changes | Inspect a single matching protocol reply and late events. Check cancellation during startup and while awaiting permission |
| Open, select and close a pane | Active tab in view, header and content agree | Read the backing resource after close. For web content, a closed page must no longer answer a snapshot request |
| Hide and stop a terminal | A hidden running job remains discoverable | Reattach to the same shell. Explicit stop must end its owned tree and report failure if it survives |
| Change settings, quit and reopen | The saved value returns | Read a fresh persisted copy and inspect the next runtime request. Include a write failure and quit before debounce |
| Run multiple providers | Independent usage, permissions and cancellation | Check identity, budgets and surviving sibling processes. Include a declined or disconnected provider |

Use a new marker for each action. Scope the match to the active chat and verify
that an unrelated chat did not change. Exercise pointer and keyboard routes,
including Space, Enter, Escape, Tab, IME composition and focus return. Test
the minimum window, normal width, display scaling and reduced motion. Capture
the first failed postcondition, the last known good state and the smallest
reproduction. Never publish prompts, credentials or private profile files.

## Make the backlog visible

Run `node scripts/desk-inventory.mjs > desk-inventory.json` with an output
path outside the checkout. Record the Git revision alongside the file. It
lists JSX controls, event handlers, role and tab targets, literal imperative
controls, candidate component placements, the public feature bullets, eval
scenarios, commands and regression contracts. Paths and line numbers refer
to that revision. Match by component, action and outcome when lines move.

Keep one verification row per effect. Record the surface, prerequisites,
action, expected immediate feedback, authoritative outcome, result after
reopening, evidence path, platform, profile, revision and verdict. A component
can generate multiple controls. A mapped menu needs one case per choice and a
keyboard path. Review dynamic and spread props by hand. No source count proves
a button was reachable. Include negative and disabled paths as well as success.

`npm run eval:validate` checks the contracts. It does not perform their steps.
Run the fixture, plan and admission checks before paid calls. Use
`npm run eval:device-probes -- --fixture eval/fixtures/device-capabilities.json`
for the synthetic inventory. For transport, start a loopback server with
`npm run eval:fixture` on an unused WORKHORSE_EVAL_FIXTURE_PORT. Point
WORKHORSE_EVAL_FIXTURE_URL at that server's /v1, run
`npm run eval:capability-smoke`, then close the fixture process. Verify that
both API shapes put the thought before the reply, that all five attachment
kinds arrived, and that the tool call parsed.

## Opt-in live provider checks

These Windows Dev checks create a named project and a visible chat, and
**spend real provider quota**. They are never part of the offline suite.
Use PowerShell 7, an idle Dev chat with an empty pane, a new writable output
path and an empty test folder that the application can read. The configured
provider must already be enabled. Use separate paths per run.

```powershell
./scripts/verify-stream.ps1 -Model grok-4.7 -Folder $blankProject -OutputPath $stream
./scripts/verify-stream.ps1 -Model grok-4.7 -Folder $toolProject -OutputPath $tool -ReadTool
./scripts/verify-stream.ps1 -Model $approvedModel -Bot $connection -Folder $customProject -OutputPath $custom
```

The script uses the normal composer command and an explicit manual model.
The test session starts in Ask and read-only mode. The text check looks for
the arithmetic result and a final marker. The tool check writes a random
value to a new proof.txt in the empty folder. It requires the correct value
in the linked answer, the original file unchanged, a completed tool record
and a visible tool row in the expanded work disclosure. It cannot prove
physical mouse or keyboard activation. Keep the project for restart checks.
A timeout ends sampling. Check the exact chat before retrying, as a request
can still be running. The script does not approve any permission prompt.

Use `-Steer` on the Grok text check to start an additional billable turn.
After visible activity on the first topic, the script redirects that same
chat through the Steer handler. Verify the new user message appears once,
the correct answer marker survives and the old marker does not reappear.
It does not retry a timed-out request.

Use `-RevealWork` to request the work disclosure on the first live thought.
Check the open thought count, stale activity label and overlap counters.
A missing expanded frame is inconclusive. A rectangle intersection is a
reason to examine the recording for clipping and occlusion.

Use `-Capture` only during a separate window recording. It requests a brief
unthrottled paint on the installed Dev desk. Record the visibility state,
note any interruption and inspect the actual clip. A fast completed response
with no live answer sample cannot prove that streaming looked right. Compare
Stop, the running state, the work label and the reply throughout. Inspect
idle samples for text growth and check the process tree independently.
A provider process can be warm without any ongoing work.

## Mission checks

For a live two-pass Grok campaign use the following command. It creates a
dedicated parent without a user message and makes two billable calls using
Link. The second pass reviews the first. Use fresh paths.

```powershell
./scripts/verify-stream.ps1 -Model grok-4.7 -Folder $emptyFolder -OutputPath $mission -Mission
```

Both workers must return the expected result and stay linked to the
same manifest on disk. Each pass must be visibly active and then complete.
The script checks that the first pass stays out of the second denominator.
It compares each worker meter with its stored Grok usage row. After an
ordinary Dev restart, run this check on the same folder and report.

```powershell
./scripts/verify-stream.ps1 -Model grok-4.7 -Folder $emptyFolder -RestoreMission $mission -OutputPath $restored
```

The restore check sends no prompt. It compares the exact parent, worker,
mission and usage record identities via a fingerprint, then reopens the
parent and checks its progress, cap, mission mode and worker states.

For a manual pass, start from a new test chat. Confirm the Mission chip and both optional
spending ceilings against the stored settings. Run a bounded, read-only
assignment. For each pass verify the selected provider, parent and child
IDs, phase, iteration, cap, worker status and result. Compare the crew tray
with the current lineup and the task report. Earlier passes must not change
the current denominator. Run stopped, interrupted, timed-out, failed and
successful cases separately. Reopen the chat, inspect history and check that
no extra worker, billing event or handoff was created. A completed worker
does not prove that its overall mission has met the acceptance criteria.

## Folder and file intake

Run the transport and folder tests on each platform with an isolated temporary
directory. Include `folder-intake`, `attachments`, `attachment-store-safety`,
`attach-pick`, `project-folder` and `folder-access`. Keep the test runner's
timeout enabled. The fixtures cover read failures, hidden descendants, duplicate
paths, same-name folders, size limits, an empty root, Unicode and long paths.
Verify that an ACP turn contains the explicit file and a linked directory.
Path links must stay out of the binary attachment store. A chat folder adds
context only to its own prompt. Check that cwd and tool roots do not change.

On Windows the installed Dev bridge can also exercise actual project creation,
file references, disk intake, the mounted composer and draft persistence. Use
PowerShell 7 from the checkout, a fresh working directory and an idle test chat
with no open tabs. Pass a new folder named `folder-final` and a new output path.
The test creates a retained synthetic project and an unsent draft. It makes
no model call. Keep the recording and the synthetic folder with the report.

```powershell
.\scripts\verify-folders.ps1 -Folder (Join-Path $evidence 'folder-final') -OutputPath (Join-Path $evidence 'folders.json')
```

The probe stages five references from the new project. Two folders share
the name src, one with forty text files. There is a separate Markdown file,
an empty file and a missing path. Require a visible warning with a working
dismiss control, two separate folder chips, two file chips, 24 persisted
entries, the explicit selection intact and the missing path excluded. Verify
the previous chat has the same draft length, folder count and attachment count
on return. Then revisit the test chat. Confirm the same four chips and no send.

Bridge staging bypasses the OS picker. Separately exercise file and directory
selection in the native dialog, cancel, drag a mixed batch and paste a screenshot.
Try disconnecting a drive and switching away while a slow selection loads.
Remove either of two same-name folders. Check the remaining absolute path.
Reload and compare the saved paths, actual prompt content and resulting tool
permissions. Reject a silent drop, cross-chat attachment, duplicate submission
or any unexpected expansion of access. Repeat with a multi-gigabyte directory
without loading its contents into the transcript.

## Rechecking navigation and background work

After building, run the bundled history worker and the reference matcher on
the same generated conversations. The benchmark checks every result, including
tie order, a missing word and an appended message. It alternates test order.
Report cold index preparation, warm queries, timer delay and memory separately.
The Node sample is useful for comparing algorithms. Measure actual window
responsiveness in the installed build as well.

```powershell
node --import tsx test/history-benchmark.ts
node scripts/verify-desk-build.mjs $packagedResources
./scripts/verify-desk.ps1 -OutputPath (Join-Path $evidence 'workspace.json') -Cycles 1 -Tabs 24 -Workspace
$folder = New-Item -ItemType Directory -Path (Join-Path $evidence 'reading-check')
./scripts/verify-reading.ps1 -Folder $folder.FullName -OutputPath (Join-Path $evidence 'reading.json')
```

The package check opens the archive and verifies the web worker. It runs
selection, discovery and a maintenance check in a temporary directory. The
meter check loads its entry without contacting a vendor. The reading check
adds a synthetic local chat, opens a step inside Work, switches away, checks
the return offset and changes the context size without sending. Recheck that
same chat with `-Resume` and the chat ID from the first report. Keep the fixture
folder empty. Use separate matched runs without `-Workspace` for tab timing.

With permission to use a live model, compare the request shown in chat setup
with the outbound adapter configuration. A live acknowledgement, the request
to a provider and that provider's eventual usage are different observations.
Verify a cold choice on the next request. Reject an unavailable option, then
try the previous working value. A double permission answer must produce one
decision. Expired requests and disconnected runtimes must produce no grants.

Open Settings → Watch and verify each idle runtime against its chat and
process tree. Pin a resumable test chat, fill the two idle slots and leave a
third idle past the grace period. Check that the pinned chat, active turns,
pending prompts, in-progress tasks and uncheckpointed sessions remain intact.
Unpin and release an eligible chat. Confirm descendant exit, then send a
follow-up and check native continuation and the latest project context.
A failed stop should allow a retry. Check handles again after a normal quit.
Never stop an unrelated process based on its name.

For an endurance run record the build, power and visibility state, sample the
same process identities before and after each burst and compare cooldowns at
5, 15, 30 and 60 minutes. Track the renderer heap and DOM independently of
private bytes and GPU memory. Flag growth above 1 MiB/minute after warmup or
a final increase above 15% for another matched run. Use the longer mixed
workload and human task trials before publishing broad performance claims.

For a warm chat switch measurement, start on one idle synthetic chat with no
workspace open. Pass a second synthetic chat from a Desk check project to
`scripts/verify-switch.ps1 -OtherChat <id> -OutputPath <new-report>`.
It alternates 25 pairs, verifies the selected ID and records synchronous React
commit time and the second animation frame callback. It requests temporary
foreground scheduling and reports focus and visibility. These times exclude
the bridge and do not measure physical input or actual screen presentation.
Check navigation separately. Press Down on a result, type another letter, and
confirm that the query changes and the draft stays intact. Space on the
focused button should still open the result.

### Background verification and recovery

- Start two new tabs in each of two fixture chats and enter different
  unsent addresses. Close one tab, change chat, and return. Check the
  selected address and Undo. Close all and repeat the round trip. Blank
  drafts should now be gone. Compare shell command drafts in both chats
  and change the working folder. No restorable draft should execute.
  Only inert tabs and commands from up to 32 recent chats are remembered
  in the current renderer. Web pages and real shells require explicit
  reopening. Never record command text or address drafts in reports.
- Start a send behind a delayed checkpoint, choose Stop, then resolve
  the checkpoint. Count provider calls. Expect zero. Repeat while replacing
  a prompt or changing access, and with a delayed acknowledgement after
  the provider starts. A child still stopping must remain active.
- Reload once with an outstanding permission and its host still attached.
  Confirm the right card survives. After a cold restart without the host,
  confirm the old card is gone and the interrupted goal is paused.
- Include one older thought and one fully retired conversation in a search
  fixture. Choose Include older history, navigate to the match, and compare
  its exact message ID. Change the term during lookup and repeat with one
  unavailable file. Check that the search reports the gap, the newer query
  wins and the save still references its offloaded rows.
