import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { emptyWorktreeTrash, ensureManagedWorktree, pruneOrphanWorktrees, worktreeTrashDir } from "../electron/worktree-host";
import { git, repoWithWorktree } from "./worktree-fixtures";

function fixture(t: TestContext) {
  const repo = repoWithWorktree("auto-safety", { ".gitignore": "draft.bin\n" });
  t.after(() => fs.rmSync(repo.root, { recursive: true, force: true }));
  const staging = path.join(fs.realpathSync.native(repo.managed) + ".pending", path.basename(repo.wt));
  const sweep = (cancelled?: () => boolean) => pruneOrphanWorktrees(repo.managed, [], { cleanOnly: true, cancelled });
  return { ...repo, staging, sweep };
}

test("automatic cleanup finds untracked work hidden by git status preferences", t => {
  const { wt, sweep } = fixture(t);
  git(wt, ["config", "status.showUntrackedFiles", "no"]);
  const file = path.join(wt, "new.txt");
  fs.writeFileSync(file, "new work");
  assert.deepEqual(sweep().removed, []);
  assert.equal(fs.readFileSync(file, "utf8"), "new work");
});

test("automatic cleanup keeps modified files hidden by either index flag", t => {
  const { wt, sweep } = fixture(t);
  const file = path.join(wt, "tracked.txt");
  for (const flag of ["assume-unchanged", "skip-worktree"]) {
    git(wt, ["update-index", "--" + flag, "tracked.txt"]);
    fs.writeFileSync(file, flag);
    assert.deepEqual(sweep().removed, []);
    assert.equal(fs.readFileSync(file, "utf8"), flag);
    fs.writeFileSync(file, "original\n");
    git(wt, ["update-index", "--no-" + flag, "tracked.txt"]);
  }
});

test("automatic cleanup rechecks ignored files and the exact detached commit before a move", t => {
  const { wt, sweep } = fixture(t);
  const file = path.join(wt, "draft.bin");
  let checks = 0;
  assert.deepEqual(sweep(() => {
    if (++checks === 2) fs.writeFileSync(file, "late work");
    return false;
  }).removed, []);
  assert.equal(fs.readFileSync(file, "utf8"), "late work");
  fs.unlinkSync(file);
  checks = 0;
  const before = git(wt, ["rev-parse", "HEAD"]);
  assert.deepEqual(sweep(() => {
    if (++checks === 2) {
      fs.writeFileSync(path.join(wt, "tracked.txt"), "local commit");
      git(wt, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "--no-gpg-sign", "-qam", "only locally"]);
    }
    return false;
  }).removed, []);
  assert.notEqual(git(wt, ["rev-parse", "HEAD"]), before);
  assert.equal(fs.readFileSync(path.join(wt, "tracked.txt"), "utf8"), "local commit");
});

test("moving a different checkout onto the same path and commit does not authorize its deletion", t => {
  const { wt, repo, sweep, root } = fixture(t);
  const other = path.join(root, "relocated");
  let checks = 0;
  const result = sweep(() => {
    if (++checks === 2) {
      git(repo, ["worktree", "move", wt, other]);
      git(repo, ["worktree", "add", "--quiet", "--detach", wt, "HEAD"]);
      const earlier = new Date(Date.now() - 2 * 60 * 60 * 1000);
      fs.utimesSync(path.join(wt, ".git"), earlier, earlier);
    }
    return false;
  });
  assert.deepEqual(result.removed, []);
  assert.ok(fs.existsSync(path.join(other, "tracked.txt")));
  assert.ok(fs.existsSync(path.join(wt, "tracked.txt")));
});

test("a late ignored write after the atomic move restores the original registered checkout", async t => {
  const { wt, managed, staging, sweep } = fixture(t);
  let written = false;
  const result = sweep(() => {
    if (!written && fs.existsSync(staging)) {
      fs.writeFileSync(path.join(staging, "draft.bin"), "during the move");
      written = true;
    }
    return false;
  });
  assert.ok(written, JSON.stringify(result));
  assert.deepEqual(result.removed, []);
  assert.match(result.kept[0].reason, /restored/);
  await emptyWorktreeTrash(managed);
  assert.equal(fs.readFileSync(path.join(wt, "draft.bin"), "utf8"), "during the move");
  assert.equal(git(wt, ["rev-parse", "--is-inside-work-tree"]), "true");
});

test("a failed rollback keeps both folders out of trash and prevents a silent replacement", async t => {
  const { wt, managed, repo, staging, sweep } = fixture(t);
  const result = sweep(() => {
    if (!fs.existsSync(staging)) return false;
    if (fs.existsSync(wt)) return true;
    fs.mkdirSync(wt);
    fs.writeFileSync(path.join(wt, "other.txt"), "replacement");
    fs.writeFileSync(path.join(staging, "draft.bin"), "first checkout");
    return true;
  });
  assert.deepEqual(result.removed, []);
  assert.match(result.kept[0].reason, /needs inspection/);
  await emptyWorktreeTrash(managed);
  assert.equal(fs.readFileSync(path.join(staging, "draft.bin"), "utf8"), "first checkout");
  assert.equal(fs.readFileSync(path.join(wt, "other.txt"), "utf8"), "replacement");
  fs.unlinkSync(path.join(wt, "other.txt"));
  fs.rmdirSync(wt);
  const open = await ensureManagedWorktree({ root: repo, sessionId: "sess_gone" }, managed);
  assert.equal(open.ok, false);
  if (!open.ok) assert.match(open.message, /previous cleanup/);
  assert.ok(!fs.existsSync(wt));
  assert.deepEqual(fs.readdirSync(worktreeTrashDir(managed)), []);
});
