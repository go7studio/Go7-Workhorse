# Performance

See [Verifying a change to the desk](VERIFY-DESK.md) for the repeatable workload,
the Windows Dev tab check and the feature review checklist.

A handful of code paths in this desk run on every keystroke, every streamed
token, or every launch. Each one has an invariant and a test that enforces it.
This page names them so a change that crosses one is recognised as a change
rather than a slowdown someone notices months later.

The budgets in `test/performance.test.ts` are **tripwires for a complexity
class**, not benchmarks. A class is a count, so the three that used to hold a
stopwatch now count the work instead: pairs compared, window steps taken. A
count reads the same on a Windows runner, on a Mac, and beside a build eating
every core. Each of those three had failed on load at least once, for a change
that never touched the code it covers. Where a count cannot state the class on
its own, the test compares the work at n against the work at 100n in the same
process, and a ratio carries no runner speed either. One wall-clock ceiling
survives, on the usage collapse, because a count cannot see a step itself
turning expensive; it sits a hundred times above the worst reading any runner
has produced.

A number crossing its budget usually means a loop became a nested loop, or a
per-turn cost became a per-token cost.

No budget in this file reads a clock now, except that one ceiling. If you add a
test here, add a counter with it.

## The hot paths

| Path | Invariant | Enforced by |
| --- | --- | --- |
| **Stream commit** | Streamed tokens coalesce to one desk commit per frame; done, cancel, and permission force a flush. A streamed token repaints the chat it belongs to, and nothing else — composer, context meter, watch bar, and Usage hold across prose growth. | `test/performance.test.ts` — "stream commits are bounded by frames, not tokens", "a streamed token does not commit the composer…", "the context meter settles on turn boundaries…", "a streamed chat cannot repaint the watch bar…", "the session pane paints its own chat…", "a streamed token does not commit Usage…" |
| **Team sync** | A received snapshot does not restart the poll effect. Shared journals poll every four seconds while enabled; paused or disabled projects do not publish a completed in-flight read. | `test/team-sync-controls.test.ts` |
| **Hydrate** | Cleaning the usage log at launch is linear in the number of events. It used to be a cross product: 1.4 s at 10,000 events, inside `hydrate()`, before the window painted. Counted as window steps through `usageCollapseWork()` rather than timed: 1.31 steps per event on a mixed log and 6.42 on one fast session, against 5,000 per event for a cross product. A hundredfold log costs 119x and 175x; a cross product would cost 10,000x. One 2 s ceiling stays on the mixed log, to catch a step that itself turns expensive. | `test/performance.test.ts` — "collapsing ten thousand usage events stays off the boot path", "ten thousand events in one fast session do not reopen the cross product" |
| **Usage collapse correctness** | The bucketed collapse returns exactly what the cross product returned, in any log order. The old implementation is kept in the test as the oracle. | `test/performance.test.ts` — "bucketed usage collapse answers exactly what the cross product answered" |
| **Sidebar index** | The sidebar is built once per desk change, keeps worker nesting, and ignores streamed prose. A running chat holds the place it was sent in. | `test/performance.test.ts` — "large desks build one sidebar index…", "sidebar ignores streamed prose but sees visible status and tool changes", "three chats running at once keep the order they were sent in" |
| **Transcript grouping** | Only the live turn is regrouped; earlier blocks keep their identity, and the incremental result equals a full regroup. Older blocks fill one idle slice at a time. | `test/performance.test.ts` — "incremental transcript rebuilds only the live turn…", "sending a new prompt keeps earlier transcript blocks", "older transcript blocks fill one idle slice at a time" |
| **Reply peel** | Peeling the planning preamble off a reply looks each answer sentence forward only until it finds the restatement that buries it, so the pairs stay well under a full sweep. A repeat peel returns the cached object instead of doing the work twice. Counted as pairs compared through `peelRestateWork()` rather than timed: about 1,500 on a 25-unit report, against about 5,000 for a sweep with no early break, and zero on a cache hit. | `test/performance.test.ts` — "peeling a restated report stays off the first-click budget" |
| **Scroll pin** | Following a stream reads and writes the scroller once per frame, not once per token, and leaving a chat drops the pending pin. | `test/performance.test.ts` — "a stream pins the transcript once a frame, not once a token" |
| **Persist** | Selecting a chat is not persist work. A selection-only change must compare equal, so typing and clicking do not journal the desk. | `test/performance.test.ts` — "selection-only desk updates do not look like persist work", "selecting a chat keeps the same sessions array when there is no draft" |
| **Hot save** | While any chat is running, a save reads the chats whose objects moved. It does not clone or serialise the idle ones. The first save of a process still reads the whole desk once, and a quiet desk still offloads transcripts. Shipping every chat on that tick cloned the desk on the main process and held the loop for about 1.4 seconds. | `test/hot-desk-save-skips-idle-chats.test.ts` |
| **Project changes** | Reading a folder 400 times in one turn still resolves to the files that were written, and each of those reads costs one title test. Counted through `projectWriteHarvestWork()` rather than timed: one row per call reaches path harvesting whether the turn holds 400 reads or 4,000, so a scrape turn costs the same however long it scraped. | `test/performance.test.ts` — "project changes skip read tools and still see the write in a long scrape turn" |
| **Idle paint** | A chat at rest runs no animation; only working and needs-you rows move. Terminal states settle. A keyframe on the resting state is one running animation per sidebar row: 854 idle chats held the renderer at 23-43% CPU and the GPU helper at 12-42%, and 0.1% with the window hidden, which is how we knew it was paint. | `test/idle-desk-paints-nothing.test.ts` — "a chat at rest runs no animation", "a sidebar horse is scaled, not zoomed" |
| **Boot rewrite decision** | Deciding whether a launch must rewrite the state costs a walk that stops at the first difference, not two serialisations of the whole desk. The old compare was 155 ms on a 46 MB file, on the main process, before first paint, to answer "nothing changed". | `test/long-term-health.test.ts` — "the JSON walk answers exactly what the two stringify calls answered", "the walk stops at the first difference…" |
| **Backup rotation** | Copying the whole state file is a ten-minute job, not a one-minute one; the fsync keeps its own minute clock so durability does not ride on it. | `test/long-term-health.test.ts` — "two saves inside the cadence rotate once", "slowing the rotation did not slow the flush…" |
| **Opening text** | A chat opens with a core: desk tools, permissions, files, the vendor boundary. The spawn law is a separate block, and it reaches a chat only on a spawn-shaped turn or an Orchestrate or Mission pin. A custom HTTP bot pays its core again on every request, so its core is marked cacheable in the shape Anthropic documents. Every rule sentence in the old bible is listed in `test/fixtures/opening-text-rules.json` and proved still to reach the same chat. A shortened sentence also records what it keeps: the condition, number, exception or named object it holds on to. Without that, a rewording proves only that some string exists, which is how "call workhorse_delete_chat with scope=loose when they ask" passed as a standing order to wipe every loose chat. The character ceiling cannot be met by dropping a rule, and no longer by compressing one until it says something else. | `test/opening-text-is-lean.test.ts` — "no rule sentence was lost when the opening text was split", "every rewording says what it keeps", "the loose-chat delete keeps its condition", "the five named laws survive word for word", "the spawn law reaches a chat that can spawn, and no other", "a chat that never got the spawn law may not spawn", "the opening text stays under its ceiling for every role" |

## How to keep it

Narrow subscriptions are the mechanism behind most of the table above.
`src/lib/store-select.ts` holds one equality function per surface, and a
component takes the smallest slice it can through `useStoreSelector`. A new
`useStore()` in a component that is visible while a chat streams will undo a
row of this table without failing anything, so prefer a selector and add its
equality to `test/performance.test.ts` in the same change.

Three habits cover the rest:

- **Measure before caching.** The markdown parser looked like the obvious
  per-token hot spot and is not: 0.29 ms for a 30 KB reply. The cost around a
  token is the commit, not the parse.
- **Watch for unbounded arrays in persisted state.** The usage log grows by one
  event per turn and is re-read on every launch. Any new list with that shape
  needs a plan for its size before it ships. Picture bytes do not belong in
  `workhorse-state.json`; they write once under `userData/attachments/`, named
  by their sha256, and the chat keeps a path. A blob is verified before the
  inline copy is cleared, and a picture that cannot be stored stays inline.
  Link helpers parse that file once per version, drop inline `data` while
  parsing, and reuse one snapshot for a whole RPC. A finished worker runtime
  is disposed; `vendorSessionId` stays so the next prompt can `session/load`.
  Enforced by `test/attachments.test.ts`,
  `test/attachment-store-safety.test.ts`, `test/link-state.test.ts`, and
  `test/workhorse.test.ts`. The store's plan for its own size: blobs are
  content-addressed so a repeated screenshot costs one file;
  `attachments/*.tmp-*` older than a day is swept by user-data-hygiene; blob
  garbage collection (deleting files no chat references) is deliberately not
  built yet — deleting a shared blob wrongly loses a picture, so it waits for
  a reference count, and until then the store grows with distinct pictures
  only.
  The same rule now covers the other thing that grew without a plan. A
  finished worker's thinking and tool rows write once to
  `userData/transcripts/<sessionId>.json` and the chat keeps a path; the prose
  and the final report stay inline, because that is what a person opens the
  chat to read. Any other chat that grows past 240 thought or tool rows spills
  the older ones the same way and keeps the newest 240 inline. Opening that
  chat does not copy the spilled rows back onto the session that gets saved.
  Measured on a year-old desk: 45.72 MB of state, 39.64 MB of it
  belonging to 624 workers whose runs had ended, thinking 16.37 MB and tool
  output 11.52 MB — 61% of a file that is parsed at every launch and serialised
  at every save. The sidecar is read back and counted before the inline rows are
  cleared, an unwritable one keeps them, and nothing is deleted: spilled rows
  stay on disk, for the same reason blobs are not collected — that waits
  for a reference count. A hidden worker is fully stripped only when
  `agentRun.status` is terminal, and `interrupted` is not terminal, because
  that is the desk stopping rather than the worker finishing. One save may write at most 25 sidecars
  (`TRANSCRIPT_OFFLOAD_PER_SAVE`), because each write flushes and the offload
  runs on the main loop before the save's first await — an unbounded first pass
  on a 624-worker desk is seconds of held loop spent fixing a stall. Opening a
  worker chat reads that one file and merges it back through
  `mergeTranscriptRows`; the chat carries `transcriptSidecar` and
  `transcriptOffloaded` until the rows are back, and dropping that pair early
  orphans the file. Enforced by `test/long-term-health.test.ts`.
- **Add the budget with the fix.** When a slow path is repaired, leave a test
  that fails if the old shape returns, with a comment saying what it cost.
- **Count the work, not the clock.** A budget in milliseconds measures the
  runner as much as the code, and on a shared runner it ends up measuring only
  the runner. Three of these budgets failed that way on one day, on pull
  requests that had not touched the code they guard, and each passed on rerun.
  Give the code a counter, assert the count. Where no counter fits, compare the
  work at two input sizes in the same process and assert the ratio: a linear
  path meets a bound a quadratic one cannot, and a ratio measured on one machine
  says nothing about that machine. Keep a wall-clock ceiling only where a count
  is blind to the risk, and set it far enough above every real reading that no
  load can reach it. `test/perf-heartbeat.test.ts` is the other half of this
  rule: where the code reads a clock, hand it the clock and step it by hand.
- **A folder the desk creates needs someone who deletes it.** Managed worktrees
  had a sweep from the start, and the sweep was handed every session id as its
  live set. Hidden workers are sessions, so every tree named a chat that still
  existed and none was ever a candidate: 626 hidden rows, 624 of them finished,
  137 trees, 59 GB — 98% of `userData` — and a prune that had removed nothing in
  a year. Two things keep that from recurring. The live set is now finished
  workers minus an age floor (`worktreeKeepSet`), not the whole desk. And the
  folder has a stated ceiling in `user-data-hygiene.ts` that the boot line
  reports against, so its size is a number in the log rather than something
  found with `du` after a disk fills. Being a candidate still grants nothing:
  every refusal in `worktree-host.ts` runs on the tree itself.
- **Keep destructive work off the paint path.** The prune ran inside
  `state:load`, between the read and the reply, so every `git` call it made was
  a call the first frame waited on — and its two-second budget, sized for that
  position, cleared about ten trees a launch against a backlog of 137. It now
  runs on a timer well after the window, where the budget can be twenty seconds
  because there is nothing left to protect but the desk's own responsiveness.
  The thirty-day sweep of hand-named state backups sits there too.

## Measuring the running app

The budgets above are tripwires in Node. The desk also watches itself run, on
every launch: the main process records every event-loop stall over 250ms to
`userData/perf/heartbeat.jsonl` — a timestamp, the gap, a one-word cause
(`state:save`, `state:read`) and, where the work has a size, the bytes it was
moving. Never content. Launch with `WORKHORSE_PERF_TRACE=1` (or
`--workhorse-perf-trace`) to drop the threshold to 80ms when you are hunting
something specific. The flag used to decide whether to record at all, and a
person opening the app from Finder sets neither gate, so `userData/perf` had
never existed on a desk that had been running for a year — the one instrument
built to explain felt jank had measured nothing. Deciding the *threshold* keeps
the shipped build honest without filling the file. It rotates at 1 MB. The
instrument exists because the main process brokers every IPC message, so a
block there is felt on every surface at once and no renderer tooling can see
it. Two independent reviews traced the felt stall to the save pipeline and
named this recorder as the first thing to build; the save's disk half now runs
off-thread (`writeVersionedStateAsync`), and whether the remaining
clone-and-stringify half justifies incremental persistence is a question the
trace answers, not a guess. One reading rule: a cause word means that work
held the loop somewhere inside the gap's window, not that it caused the whole
gap — a tagged region overlapping the window's edge takes full blame, so treat
a single surprising row as a hint and a repeated one as evidence.

## On file size

`src/lib/store.tsx` is large, and a few other files are near it. Size is not
itself a bug and there is no line-count gate here — but a big file is where a
second home for one fact tends to appear, and that is a correctness problem.
When you are already inside one of these files, prefer routing through the
callback that exists over writing a second path beside it.

## Typechecking

`npm run build` typechecks the app (`tsconfig.json`) and the suite
(`tsconfig.test.json`) separately. The test project runs under `tsx`, so it
allows the `.ts`/`.tsx` import paths the suite actually uses; nothing is
emitted from either.
