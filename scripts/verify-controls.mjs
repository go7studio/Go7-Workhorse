// Synthetic services only. These checks stop at the callback or the annotated fixture state.
import assert from "node:assert/strict";
import { check, effectFor, find, fixture, loadControls, render, results, scenario } from "./control-runtime.mjs";

const { SessionSetup, Settings, WorkshopBlock } = await loadControls(["src/ui/SessionSetup.tsx","src/ui/Settings.tsx","src/ui/ComputerSeatCard.tsx","src/ui/SkillsPane.tsx","src/ui/WorkshopBlock.tsx","src/ui/UsagePane.tsx","src/ui/WatchPane.tsx","src/ui/RoutingPane.tsx","src/ui/LearningPane.tsx","src/ui/BotKnowledgePane.tsx","src/ui/RuntimePanel.tsx"]);
const { desk, record, calls } = fixture();
const events = [
  "setUsageRange", "setUsagePlanWindow", "closeUsage", "closeSettings", "setSettingsSection", "setTheme", "updateProfile", "setRetentionDays",
  "openSettings", "openAddBot", "setSessionVendor", "setSessionModel", "setSessionEffort",
  "setSessionFastMode", "setSessionContextWindow", "setSessionRoutingMode", "setMode", "setSandbox",
  "setChatPreset", "setComputer", "setDeskAccess", "setChromeAlways", "setComputerDefault",
  "setLlmEnabled", "setCustomBotEnabled", "updateAgentSystems", "refreshAgentRuntimes", "updateSkillDiscovery",
];
for (const key of events) desk[key] = record(key);
desk.team.setEnabled = record("team");
desk.setSessionEnvironment = record("workspace", Promise.resolve({ ok: true, message: "Selected" }));
desk.checkAppUpdate = record("check", Promise.resolve({}));
desk.applyAppUpdate = record("apply");
desk.importDeskSkill = record("importSkill", Promise.resolve({ ok: false, message: "Cancelled" }));
globalThis.window = { workhorse: {
  revealWorktrees: record("show"),
  exportDiagnostics: record("export", Promise.resolve({ ok: false, message: "Cancelled" })),
} };

const text = (view, value) => find(view, row => row.text === value);
const label = (view, value) => find(view, row => row.label === value);
function dispatch(row, method, args = [], change) {
  check(row, method + " " + JSON.stringify(args), () => {
    assert.ok(!row.props.disabled, "disabled " + row.id);
    calls.length = 0;
    if (change !== undefined) row.props.onChange({ target: { value: change } });
    else row.props.onClick();
    assert.deepEqual(calls, [[method, ...args]], row.id);
  });
}
const blocked = row => check(row, "disabled", () => assert.equal(row.props.disabled, true, row.id));
const settings = section => {
  desk.settingsSection = section;
  return render(desk, Settings);
};
const setup = () => render(desk, SessionSetup, { onClose: record("close") });
const policy = { "Ask each time": "ask", "Accept edits": "accept-edits", "Always allow": "always-approve", "Plan mode": "plan" };
const sandboxes = { "Full access": "off", "Workspace only": "workspace", "Read-only": "read-only", Strict: "strict" };
const first = setup();
dispatch(label(first, "Close model and chat settings"), "close");
dispatch(text(first, "Auto"), "setSessionRoutingMode", ["auto"]);
dispatch(text(first, "Attach LLM"), "openSettings", ["llms"]);
dispatch(text(first, "Grok 4.6"), "setSessionModel", ["grok", "grok-4.6"]);
dispatch(text(first, "Fast"), "setSessionFastMode", [true]);
dispatch(find(first, r => r.text === "Off" && r.props["aria-selected"]), "setSessionFastMode", [false]);
dispatch(text(first, "High"), "setSessionEffort", ["high"]);
dispatch(text(first, "256k"), "setSessionContextWindow", [256000]);
dispatch(find(first, r => r.props.className === "setup-switch"), "setChatPreset", ["blender", true]);
for (const [word, id] of Object.entries(policy)) dispatch(text(first, word), "setMode", [id]);
for (const [word, id] of Object.entries(sandboxes)) dispatch(text(first, word), "setSandbox", [id]);
blocked(text(first, "Isolated worktree"));
blocked(text(first, "Local folder"));
desk.projects = [{ id: "p", name: "Test", folders: [{ path: "fixture" }] }];
desk.session.projectId = "p";
dispatch(text(setup(), "Isolated worktree"), "workspace", ["worktree"]);
desk.session.environment = { kind: "worktree", path: "other", gitRoot: "fixture" };
dispatch(text(setup(), "Local folder"), "workspace", ["local"]);

const providers = { Grok: "grok", Claude: "claude", Cursor: "cursor", Codex: "codex" };
for (const id of Object.values(providers)) Object.assign(desk.settings.llms[id], { connected: true, enabled: true });
desk.settings.customBots = [{ id: "bot", model: "try-a", models: ["try-b"], name: "Demo", baseUrl: "https://example.invalid", enabled: true, color: "#fff" }];
const stock = setup();
for (const [word, id] of Object.entries(providers)) dispatch(text(stock, word), "setSessionVendor", [id]);
dispatch(text(stock, "Demo"), "setSessionVendor", ["custom", "bot"]);
for (const status of ["running", "needs-input"]) {
  desk.session.status = status;
  const busy = setup();
  for (const choice of ["Grok", "Demo", "Auto", "Fast", "High", "Grok 4.6", "Local folder", "Isolated worktree"]) blocked(text(busy, choice));
}
desk.session.status = "idle";
Object.assign(desk.session, { provider: "custom", customBotId: "bot", model: "try-a" });
const custom = setup();
dispatch(text(custom, "try-b"), "setSessionModel", ["custom", "try-b", "bot"]);
for (const word of ["Off", "On", "Always"]) {
  dispatch(find(custom, row => row.text === word && row.id.includes("ComputerSeatCard")), "setComputer", [word.toLowerCase()]);
}

desk.appUpdate = { version: "0.0.0" };
const profile = settings("profile");
dispatch(text(profile, "Back"), "closeSettings");
for (const [placeholder, field, value] of [["Your name", "name", "Fixture"], ["@you", "handle", "@fixture"]]) {
  const row = find(profile, item => item.props.placeholder === placeholder);
  dispatch(row, "updateProfile", [{ [field]: value }], value);
  desk.settings.profile[field] = value;
  check(row, "reads " + field, () => assert.equal(find(settings("profile"), item => item.props.placeholder === placeholder).props.value, value));
}
for (const word of ["On", "Off"]) dispatch(text(profile, word), "team", [word === "On"]);
for (const word of ["System", "Light", "Dark"]) {
  const row = text(profile, word);
  dispatch(row, "setTheme", [word.toLowerCase()]);
  desk.theme = word.toLowerCase();
  check(row, "reads " + word, () => assert.equal(text(settings("profile"), word).props["aria-checked"], true));
}
dispatch(text(profile, "Check now"), "check", [{ reveal: true }]);
dispatch(text(profile, "Install 0.0.0"), "apply", ["0.0.0"]);
dispatch(text(profile, "Show"), "show");
dispatch(text(profile, "Export"), "export");
for (const days of [0, 30, 3650]) dispatch(find(profile, r => r.props.type === "number"), "setRetentionDays", [days], String(days));
desk.appUpdateBusy = true;
blocked(text(settings("profile"), "Installing…"));
desk.appUpdateBusy = false;
const llms = settings("llms");
for (const [word, id] of Object.entries(providers)) dispatch(label(llms, "Disable " + word), "setLlmEnabled", [id, false]);
dispatch(label(llms, "Disable Demo"), "setCustomBotEnabled", ["bot", false]);
dispatch(find(llms, r => r.props.className === "usage-brain add"), "openAddBot");
for (const [word, mode] of Object.entries(policy)) dispatch(text(llms, word), "setDeskAccess", [{ mode }]);
for (const [word, sandbox] of Object.entries(sandboxes)) dispatch(text(llms, word), "setDeskAccess", [{ sandbox }]);
for (const word of ["On", "Off"]) dispatch(find(llms, row => row.text === word && row.props.role === "radio"), "setComputerDefault", [word.toLowerCase()]);
for (const word of ["Ask each chat", "All chats"]) dispatch(text(llms, word), "setChromeAlways", [word === "All chats"]);
dispatch(text(llms, "Recheck"), "refreshAgentRuntimes");
for (const [value, patch] of [["project:p", { inboundProjectId: "p" }], ["chat", { inboundSessionId: "chat" }], ["", {}]]) {
  dispatch(label(llms, "Inbound parent"), "updateAgentSystems", [patch], value);
}
const skills = settings("skills");
dispatch(label(skills, "Suggest skills from wording"), "updateSkillDiscovery", [{ suggestFromWording: false }]);
dispatch(label(skills, "Include plugin packs in auto-load"), "updateSkillDiscovery", [{ includePluginPacks: true }]);
dispatch(text(skills, "Import"), "importSkill");

const tabs = { Profile: "profile", LLMs: "llms", Skills: "skills", Workshop: "workshop", "Bot knowledge": "bot-knowledge",
  Routing: "routing", Learning: "learning", Usage: "usage", Watch: "watch" };
for (const [word, section] of Object.entries(tabs)) {
  const row = text(profile, word);
  dispatch(row, "setSettingsSection", [section]);
  const target = settings(section);
  check(row, "selected " + section, () => assert.equal(text(target, word).props["aria-selected"], true));
}
const usage = settings("usage");
for (const word of ["Today", "Week", "Month", "All"]) dispatch(text(usage, word), "setUsageRange", [word.toLowerCase()]);
dispatch(text(usage, "5h"), "setUsagePlanWindow", ["short"]);
dispatch(text(usage, "Weekly"), "setUsagePlanWindow", ["weekly"]);
dispatch(text(usage, "Back"), "closeUsage");

for (const event of ["updateRouting", "updateWatch", "updateJudge", "saveBotKnowledgeDepth", "updateLearning"]) {
  desk[event] = record(event);
}
const knowledge = settings("bot-knowledge");
for (const [index, depth] of ["quick", "balanced", "deep"].entries()) {
  dispatch(label(knowledge, "Depth"), "saveBotKnowledgeDepth", [depth], String(index));
}
const routing = settings("routing");
for (const [name, property] of [
  ["Route the work the desk hands out", "enabled"], ["Allow local models", "allowLocal"],
  ["Include harnesses", "includeExternalAgents"], ["Weigh leftover", "capacityAware"],
  ["Prefer spare", "preferExcess"], ["Judge reports", "enabled"],
]) {
  const row = label(routing, name);
  if (row.props.disabled) blocked(row);
  else dispatch(row, name === "Judge reports" ? "updateJudge" : "updateRouting", [{ [property]: !row.props["aria-checked"] }]);
}
dispatch(label(routing, "Weekly reserve percent"), "updateRouting", [{ reservePercent: 42 }], "42");
const watch = settings("watch");
dispatch(label(watch, "Desktop notification"), "updateWatch", [{ desktopNotify: !desk.settings.watch.desktopNotify }]);
const learning = settings("learning");
for (const word of ["Off", "Capture", "Review", "Automatic"]) {
  dispatch(text(learning, word), "updateLearning", [{ mode: word.toLowerCase() }]);
}
const compiler = find(learning, row => row.tag === "select");
dispatch(compiler, "updateLearning", [{ compilerProvider: "custom", compilerModel: "try-a", compilerCustomBotId: "bot" }], "bot");
dispatch(compiler, "updateLearning", [{ compilerProvider: undefined, compilerModel: undefined, compilerCustomBotId: undefined }], "");
// An empty event stream is intentional. No real learning, access changes,
// software installs, exports, linking or network requests occur here.
for (const name of ["learningCompile", "learningStats", "pickExportFolder"]) {
  window.workhorse[name] = record(name, Promise.resolve(undefined));
}
dispatch(text(learning, "Index"), "learningStats");
dispatch(text(learning, "Learning brief"), "learningCompile");
dispatch(text(learning, "Backfill last day"), "learningCompile");
dispatch(text(learning, "Export"), "pickExportFolder");

await scenario(() => {
  const open = text(settings("learning"), "Forget");
  calls.length = 0;
  open.props.onClick();
  const cancel = text(settings("learning"), "Cancel");
  check(open, "opens confirmation before deletion", () => assert.deepEqual(calls, []));
  cancel.props.onClick();
  check(cancel, "dismisses without data changes", () => {
    assert.deepEqual(calls, []);
    assert.ok(!settings("learning").rows.some(r => r.text === "Cancel"));
  });
});

await scenario(() => {
  const open = label(settings("watch"), "Choose watched bots");
  open.props.onClick();
  const active = settings("watch");
  const done = label(active, "Done choosing Daily bank bots");
  const grok = find(active, r => r.label.startsWith("Grok "));
  check(open, "enables bot selection", () => assert.ok(!grok.props.disabled));
  calls.length = 0;
  grok.props.onClick();
  check(grok, "selects Grok in Daily bank", () => {
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "updateWatch");
    assert.ok(JSON.stringify(calls[0][1]).includes("grok"));
  });
  done.props.onClick();
  check(done, "locks bot tiles again", () => assert.ok(settings("watch").rows.some(row => row.props.disabled)));
});

await scenario(() => {
  const tile = find(settings("usage"), row => row.props.className === "usage-brain" && row.text.startsWith("Grok "));
  calls.length = 0;
  tile.props.onClick();
  const detail = settings("usage");
  check(tile, "drills into a provider", () => assert.ok(!detail.rows.some(r => r.props.className === "usage-brain")));
  dispatch(text(detail, "Week"), "setUsageRange", ["week"]);
  calls.length = 0;
  const back = text(detail, "Back");
  back.props.onClick();
  check(back, "returns to overview before closing", () => {
    assert.deepEqual(calls, []);
    assert.ok(settings("usage").rows.some(r => r.props.className === "usage-brain"));
  });
});

await scenario(async () => {
  desk.probeCustomBot = record("probeBot", Promise.resolve({ message: "Sample" }));
  desk.refreshVendorModels = record("refresh");
  window.workhorse.customBotCatalog = record("catalog", Promise.resolve({ models: [] }));
  const card = find(settings("llms"), r => r.props.className === "llm-brain-open" && r.text.startsWith("Demo "));
  card.props.onClick();
  const detail = settings("llms");
  check(card, "shows bot details", () => assert.ok(text(detail, "Test API")));
  dispatch(text(detail, "Disable"), "setCustomBotEnabled", ["bot", false]);
  dispatch(text(detail, "Test API"), "probeBot", ["bot"]);
  calls.length = 0;
  const request = effectFor(detail, "customBotCatalog");
  const stop = request.effect();
  await Promise.resolve();
  assert.deepEqual(calls, [["catalog", "bot"], ["refresh"]]);
  const again = render({ ...desk, catalogRev: 2 }, Settings);
  const second = effectFor(again, "customBotCatalog");
  assert.ok(request.deps.every((value, i) => Object.is(value, second.deps[i])), "catalog response restarted its own fetch");
  stop();
});

await scenario(async () => {
  const listing = {
    id: "example", name: "Example pack", description: "Fixture", version: "1.0.0", contract: 1,
    on: false, granted: [], sources: ["feed", "extra"].map(id => ({ id, kind: "json", path: id, pollMs: 2000, maxBytes: 128 })),
  };
  window.workhorse.workshopList = async () => [listing];
  desk.updateWorkshop = record("grant", Promise.resolve());
  desk.setSessionWorkshopPacks = record("enableHere");
  desk.settings.localCompute.hosts = ["first", "second"].map(id => ({
    id, label: id, enabled: true, baseUrl: "https://" + id + ".invalid",
  }));
  const packs = () => render(desk, WorkshopBlock, { surface: "chat", sessionId: "chat" });
  effectFor(packs(), "reload();").effect();
  await Promise.resolve();
  calls.length = 0;
  const start = text(packs(), "Turn on");
  start.props.onClick();
  check(start, "presents host and sources before writing", () => assert.deepEqual(calls, []));
  const host = label(packs(), "Host");
  host.props.onChange({ target: { value: "second" } });
  check(host, "updates the source URL preview", () => assert.ok(packs().html.includes("https://second.invalid/")));
  const boxes = () => packs().rows.filter(row => row.props.type === "checkbox");
  assert.equal(boxes().length, 2);
  boxes()[0].props.onChange();
  boxes()[1].props.onChange();
  blocked(text(packs(), "Confirm"));
  const second = boxes()[1];
  second.props.onChange();
  check(second, "allows exactly source two", () => assert.deepEqual(boxes().map(row => row.props.checked), [false, true]));
  const confirm = text(packs(), "Confirm");
  confirm.props.onClick();
  await Promise.resolve();
  check(confirm, "writes only selected host and sources then attaches to this chat", () => {
    const saved = calls[0][1].packs[0];
    assert.equal(saved.hostId, "second");
    assert.deepEqual(saved.sources, ["extra"]);
    assert.deepEqual(Object.keys(saved.sourceFingerprints), ["extra"]);
    assert.deepEqual(calls[1], ["enableHere", "chat", ["example"]]);
  });
});


process.stdout.write(JSON.stringify(results()) + "\n");
