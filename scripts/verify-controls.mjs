// Synthetic services only. These checks stop at the callback or the annotated fixture state.
import assert from "node:assert/strict";
import { check, effectFor, find, fixture, loadControls, render, results, scenario } from "./control-runtime.mjs";

const { SessionSetup, Settings, WorkshopBlock, ApiToolsPane, McpServersPane, LocalComputeBlock, TeamBlock, ChatRow, JoinTeamField, CrewTray, ActivityPanel, ReassignMenu, ChildNeedsPill, ActivityHeaderButton, BackgroundBrowserStrip, VendorTasksStrip, MediaFocus, MediaNoteCard, BotForm, AddBot } = await loadControls(["src/ui/SessionSetup.tsx","src/ui/Settings.tsx","src/ui/ComputerSeatCard.tsx","src/ui/SkillsPane.tsx","src/ui/WorkshopBlock.tsx","src/ui/UsagePane.tsx","src/ui/WatchPane.tsx","src/ui/RoutingPane.tsx","src/ui/LearningPane.tsx","src/ui/BotKnowledgePane.tsx","src/ui/RuntimePanel.tsx","src/ui/ApiToolsPane.tsx","src/ui/McpServersPane.tsx","src/ui/LocalComputeBlock.tsx","src/ui/TeamBlock.tsx","src/ui/ChatRow.tsx","src/ui/CrewTray.tsx","src/ui/ActivityPanel.tsx","src/ui/ReassignMenu.tsx","src/ui/BackgroundBrowserStrip.tsx","src/ui/VendorTasksStrip.tsx","src/ui/MediaFocus.tsx","src/ui/BotForm.tsx","src/ui/AddBot.tsx"]);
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
dispatch(find(llms, r => r.text === "Recheck" && r.id.includes("/Settings.tsx")), "refreshAgentRuntimes");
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


// Repaint controlled inputs after every edit. Save is checked independently
// so changing the field and then dropping it from the payload fails.
function field(view, placeholder) {
  return find(view, r => r.props.placeholder === placeholder);
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function edit(renderForm, pick, value) {
  const row = pick(renderForm());
  const key = typeof value === "boolean" ? "checked" : "value";
  assert.ok(!row.props.disabled);
  row.props.onChange({ target: { [key]: value } });
  check(row, "reads back edited " + key, () => assert.equal(pick(renderForm()).props[key], value));
}
function openForm(view, name, read, expected) {
  const row = text(view, name);
  row.props.onClick();
  check(row, "shows " + expected, () => assert.ok(text(read(), expected)));
}
const checksIn = view => view.rows.filter(r => r.props.type === "checkbox");
const form = component => () => render(desk, component);
await scenario(async () => {
  const view = form(McpServersPane);
  desk.setMcpServers = record("servers", Promise.resolve());
  openForm(view(), "Add server", view, "Save");
  const save = text(view(), "Save");
  calls.length = 0;
  save.props.onClick();
  check(save, "requires name and command", () => {
    assert.deepEqual(calls, []);
    assert.match(view().html, /Name and command are required/);
  });
  edit(view, v => field(v, "codebase-memory"), "test-server");
  edit(view, v => field(v, "codebase-memory-mcp"), "fixture-command");
  edit(view, v => find(v, r => r.tag === "textarea" && !r.props.placeholder), "one\ntwo");
  edit(view, v => checksIn(v)[1], true);
  edit(view, v => field(v, "GITHUB_TOKEN=…"), "not an entry");
  text(view(), "Save").props.onClick();
  assert.deepEqual(calls, []);
  assert.match(view().html, /NAME=value/);
  edit(view, v => field(v, "GITHUB_TOKEN=…"), "FIXTURE=one=two");
  text(view(), "Save").props.onClick();
  await tick();
  const [name, [server]] = calls[0];
  check(save, "saves exact arguments and one runtime", () => {
    assert.equal(name, "servers");
    assert.equal(server.command, "fixture-command");
    assert.deepEqual(server.args, ["one", "two"]);
    assert.deepEqual(server.env, { FIXTURE: "one=two" });
    assert.equal(server.runtimeIds.length, 1);
    assert.equal(server.includeTools, undefined);
  });
  desk.settings.mcpServers = [server];
  openForm(view(), "Edit", view, "Cancel");
  edit(view, v => checksIn(v)[0], true);
  edit(view, v => checksIn(v).at(-1), false);
  blocked(checksIn(view())[0]);
  openForm(view(), "Cancel", view, "Edit");
  dispatch(text(view(), "Disable"), "servers", [[{ ...server, enabled: false }]]);
  calls.length = 0;
  desk.probeMcpServer = record("probeServer", Promise.resolve({ ok: true, message: "Connected", tools: ["sample"] }));
  dispatch(text(view(), "Test"), "probeServer", ["test-server"]);
  await tick();
  edit(view, v => checksIn(v).at(-1), false);
  edit(view, v => checksIn(v).at(-1), true);
  openForm(view(), "Cancel", view, "Delete");
  calls.length = 0;
  openForm(view(), "Delete", view, "Delete for good");
  assert.deepEqual(calls, []);
  dispatch(text(view(), "Delete for good"), "servers", [[]]);
  desk.settings.mcpServers = [];
});

await scenario(async () => {
  const view = form(ApiToolsPane);
  desk.setApiTools = record("tools", Promise.resolve());
  desk.testApiTool = record("testTool", Promise.resolve({ ok: false, message: "Fixture offline" }));
  openForm(view(), "+ Custom API Tool", view, "Back");
  const save = text(view(), "Save");
  calls.length = 0;
  save.props.onClick();
  assert.deepEqual(calls, []);
  assert.match(view().html, /Enter a tool name/);
  for (const [hint, value] of [
    ["Lovart", "Example API"], ["https://lgw.lovart.ai", "https://example.invalid"],
    ["Art & image generation API tool", "Fixture only"], ["Paste API key…", "fixture-only"],
  ]) edit(view, v => field(v, hint), value);
  edit(view, v => find(v, r => r.tag === "select" && !r.props["aria-label"]), "header");
  edit(view, v => field(v, "xi-api-key"), "x-example");
  edit(view, v => checksIn(v)[0], false);
  edit(view, v => checksIn(v)[1], !checksIn(view())[1].props.checked);
  for (const [name, value] of [
    ["Action name", "sample"], ["HTTP method", "GET"], ["Endpoint path", "/sample"],
    ["Action description", "Fixture"], ["HTTP method", "POST"], ["Default JSON body", "[]"],
  ]) edit(view, v => label(v, name), value);
  text(view(), "Save").props.onClick();
  assert.deepEqual(calls, []);
  assert.match(view().html, /must be a JSON object/);
  edit(view, v => label(v, "Default JSON body"), '{"n":2}');
  edit(view, v => checksIn(v).at(-1), true);
  const add = text(view(), "Add action");
  add.props.onClick();
  const actions = () => view().rows.filter(r => r.label === "Action name");
  check(add, "adds second endpoint", () => assert.equal(actions().length, 2));
  const remove = view().rows.filter(r => r.text === "Remove").at(-1);
  remove.props.onClick();
  check(remove, "removes just the second endpoint", () => assert.equal(actions().length, 1));
  const test = text(view(), "Test");
  test.props.onClick();
  await tick();
  check(test, "exposes test failure without discarding edits", () => assert.match(view().html, /Fixture offline/));
  text(view(), "Save").props.onClick();
  await tick();
  const [tool] = calls[1][1];
  check(save, "saves tested endpoint, scope and body", () => {
    assert.equal(calls[1][0], "tools");
    assert.deepEqual(tool, calls[0][1]);
    assert.equal(tool.actions[0].path, "/sample");
    assert.equal(tool.actions[0].method, "POST");
    assert.equal(tool.actions[0].saveBinaryOutput, true);
    assert.deepEqual(tool.actions[0].defaultBody, { n: 2 });
    assert.equal(tool.authHeaderName, "x-example");
    assert.equal(tool.runtimeIds.length, 1);
  });
  desk.settings.apiTools = [tool];
  dispatch(text(view(), "Disable"), "tools", [[{ ...tool, enabled: false }]]);
  dispatch(text(view(), "Test"), "testTool", [tool]);
  await tick();
  openForm(view(), "Edit", view, "Back");
  openForm(view(), "Back", view, "Edit");
  calls.length = 0;
  openForm(view(), "Delete", view, "Delete for good");
  assert.deepEqual(calls, []);
  dispatch(text(view(), "Delete for good"), "tools", [[]]);
  desk.settings.apiTools = [];
});

await scenario(async () => {
  const view = form(LocalComputeBlock);
  desk.settings.localCompute = { version: 1, hosts: [] };
  desk.updateLocalCompute = record("local");
  const local = (hosts) => [{ version: 1, hosts, legacyEnvironmentFallback: false }];
  blocked(text(view(), "Recheck"));
  openForm(view(), "Add host", view, "Cancel");
  blocked(text(view(), "Add"));
  for (const [hint, value] of [
    ["Render host", "Fixture"], ["render-host", "example"], ["http://127.0.0.1:8788", "http://127.0.0.1:8788"],
    ["Choose a private token file", "relative.invalid"],
  ]) edit(view, v => field(v, hint), value);
  blocked(text(view(), "Add"));
  const tokenFile = "/fixture/does-not-exist";
  window.workhorse.pickLocalComputeTokenFile = record("pick", Promise.resolve(tokenFile));
  dispatch(text(view(), "Choose…"), "pick");
  await tick();
  calls.length = 0;
  const add = text(view(), "Add");
  add.props.onClick();
  const host = calls[0][1].hosts[0];
  check(add, "new host has no permissions by default", () => {
    assert.equal(calls[0][0], "local");
    assert.equal(host.id, "example");
    assert.equal(host.tokenFile, tokenFile);
    assert.deepEqual(host.allowedCallerRoles, []);
    assert.deepEqual(host.allowedCapabilities, []);
    assert.deepEqual(host.allowedContinuations, []);
  });
  desk.settings.localCompute.hosts = [host];
  for (const [word, role] of [["Workhorse", "desk"], ["Connected apps", "external-runtime"], ["Workers", "worker"], ["Auditors", "auditor"]]) {
    dispatch(text(view(), word), "local", local([{ ...host, allowedCallerRoles: [role] }]));
  }
  dispatch(text(view(), "Disable"), "local", local([{ ...host, enabled: false }]));
  window.workhorse.probeLocalCompute = record("probeHost", Promise.resolve([{
    hostId: "example", status: "healthy", checkedAt: 1,
    capabilities: [{ id: "example.read", description: "Sample capability", profileId: "example", outputRoles: [] }],
  }]));
  dispatch(text(view(), "Recheck"), "probeHost", [[host]]);
  await tick();
  dispatch(label(view(), "Sample capability"), "local", local([{ ...host, allowedCapabilities: ["example.read"] }]));
  desk.settings.localCompute.hosts = [{ ...host, allowedCapabilities: ["old"] }];
  dispatch(find(view(), r => r.props.className?.includes("stale")), "local", local([host]));
  dispatch(text(view(), "Remove"), "local", local([]));
  desk.settings.localCompute.hosts = [];
});

await scenario(async () => {
  const view = form(McpServersPane);
  const original = { name: "one", command: "fixture-a", args: [] };
  desk.settings.mcpServers = [original];
  let resolve;
  desk.probeMcpServer = () => new Promise(done => { resolve = done; });
  text(view(), "Test").props.onClick();
  openForm(view(), "Add server", view, "Cancel");
  edit(view, v => field(v, "codebase-memory"), "not-saved-yet");
  resolve({ ok: true, message: "Connected", tools: [] });
  await tick();
  assert.equal(field(view(), "codebase-memory").props.value, "not-saved-yet", "late test discarded the form");
  desk.settings.mcpServers = [];
});

await scenario(async () => {
  const view = form(McpServersPane);
  desk.settings.mcpServers = [{ name: "sample", command: "mock", args: [] }];
  desk.probeMcpServer = async () => { throw Error("unavailable"); };
  const test = text(view(), "Test");
  test.props.onClick();
  await tick();
  check(test, "recovers after rejected probe", () => {
    assert.match(view().html, /test failed/i);
    assert.ok(!text(view(), "Test").props.disabled);
  });
  desk.settings.mcpServers = [];
});
await scenario(async () => {
  const view = form(LocalComputeBlock);
  desk.settings.localCompute.hosts = [{
    id: "sample", enabled: true, allowedCallerRoles: [], allowedCapabilities: [], allowedContinuations: [],
  }];
  window.workhorse.probeLocalCompute = async () => { throw Error("unavailable"); };
  const test = text(view(), "Recheck");
  test.props.onClick();
  await tick();
  check(test, "re-enables Recheck after rejection", () => {
    assert.match(view().html, /check failed/i);
    assert.ok(!text(view(), "Recheck").props.disabled);
  });
  desk.settings.localCompute.hosts = [];
});

await scenario(async () => {
  const view = form(McpServersPane);
  desk.settings.mcpServers = [];
  let accepted = false;
  desk.setMcpServers = async servers => {
    desk.settings.mcpServers = servers;
    if (!accepted) throw Error("save refused");
  };
  openForm(view(), "Add server", view, "Save");
  edit(view, v => field(v, "codebase-memory"), "retry");
  edit(view, v => field(v, "codebase-memory-mcp"), "fixture-command");
  edit(view, v => checksIn(v)[1], true);
  const save = text(view(), "Save");
  save.props.onClick();
  await tick();
  check(save, "keeps input and distinguishes an unconfirmed save", () => {
    assert.match(view().html, /saving was not confirmed/i);
    assert.equal(field(view(), "codebase-memory").props.value, "retry");
  });
  accepted = true;
  text(view(), "Save").props.onClick();
  await tick();
  check(save, "retry persists exactly one record", () => {
    assert.match(view().html, /retry saved/);
    assert.equal(desk.settings.mcpServers.length, 1);
  });
  desk.settings.mcpServers = [];
});

globalThis.document = { body: {} };
const project = { id: "alpha", name: "Alpha", team: {} };
const methods = ["share", "takeInbox", "handInbox", "setCeiling", "shareWorkshopGrant", "turnOn", "turnOff", "changeFolder", "dissolve", "join"];
desk.team = { enabled: true, seat: "one", snapshots: { alpha: {
  locator: "sample", members: ["one", "two"], inboxOwner: "two", total: { tokens: 0, costUsd: 0, bySeat: [] },
  waiting: [], grants: [],
} } };
for (const method of methods) desk.team[method] = record(method, Promise.resolve({ ok: true, message: "Saved" }));
const people = (p = project) => render(desk, TeamBlock, { project: p });
const chat = fixture({ projectId: "alpha", messages: [{ id: "msg", role: "user", text: "test", createdAt: 1 }] }).desk.session;
const actions = {};
for (const name of ["selectSession", "renameSession", "forkFrom", "moveSession", "archiveSession", "deleteWorkers", "deleteSession"]) {
  actions[name] = record(name);
}
actions.exportSession = record("exportSession", Promise.resolve({ ok: true }));
const chatRow = (session = chat) => render(desk, ChatRow, {
  session, workerCount: 2, onToggleWorkers: record("toggle"),
  desk: { settings: desk.settings, projects: [project, { id: "beta", name: "Beta" }], actions },
});
const ev = { stopPropagation() {}, preventDefault() {} };

await scenario(async () => {
  const individual = { id: "alpha" };
  const off = { id: "alpha", team: { off: true } };
  desk.team.enabled = false;
  blocked(text(people(individual), "Share project"));
  desk.team.enabled = true;
  dispatch(text(people(individual), "Share project"), "share", ["alpha"]);
  for (const [name, method] of [
    ["Take inbox", "takeInbox"], ["Change folder", "changeFolder"], ["Turn off sync", "turnOff"],
  ]) dispatch(text(people(), name), method, ["alpha"]);
  dispatch(text(people(off), "Turn on sync"), "turnOn", ["alpha"]);
  blocked(text(people(), "Hand over"));
  edit(people, v => label(v, "Hand the inbox to"), "one");
  dispatch(text(people(), "Hand over"), "handInbox", ["alpha", "one"]);
  edit(people, v => label(v, "Shared ceiling in dollars"), "bad");
  const invalid = text(people(), "Set ceiling");
  calls.length = 0;
  invalid.props.onClick();
  check(invalid, "invalid amount stays local", () => {
    assert.deepEqual(calls, []);
    assert.match(people().html, /Enter a dollar amount/);
  });
  edit(people, v => label(v, "Shared ceiling in dollars"), "12.50");
  dispatch(text(people(), "Set ceiling"), "setCeiling", ["alpha", 12.5]);
  const next = { ...project, id: "beta" };
  check(text(people(), "Leave team"), "switch remounts confirmation and pending team responses", () => {
    assert.equal(TeamBlock({ project }).key, "alpha");
    assert.equal(TeamBlock({ project: next }).key, "beta");
  });
  desk.team.snapshots.alpha.members = ["two", "three"];
  blocked(text(people(), "Hand over"));
  desk.team.snapshots.alpha.members = ["one", "two"];
  openForm(people(), "Leave team", people, "Yes, leave");
  openForm(people(), "Cancel", people, "Leave team");
  openForm(people(), "Leave team", people, "Yes, leave");
  dispatch(text(people(), "Yes, leave"), "dissolve", ["alpha"]);
  const hosts = desk.settings.localCompute;
  const packs = desk.settings.workshop.packs;
  desk.settings.localCompute = { hosts: [{ id: "worker" }] };
  desk.settings.workshop.packs = [{ id: "sample", on: true, hostId: "worker" }];
  dispatch(text(people(), "Share sample"), "shareWorkshopGrant", ["alpha", "sample"]);
  desk.settings.localCompute = hosts;
  desk.settings.workshop.packs = packs;
  const prop = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  try {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: record("copy", Promise.resolve()) } });
    dispatch(text(people(), "Copy locator"), "copy", ["sample"]);
    await tick();
    assert.match(people().html, /Locator copied/);
  } finally {
    if (prop) Object.defineProperty(navigator, "clipboard", prop);
    else delete navigator.clipboard;
  }
});
await scenario(async () => {
  const read = () => render(desk, JoinTeamField, { onJoined: record("joined") });
  blocked(text(read(), "Join"));
  edit(read, v => field(v, "Paste a team locator"), "sample");
  const join = text(read(), "Join");
  desk.team.join = record("join", Promise.resolve({ ok: false, message: "Unavailable" }));
  dispatch(join, "join", ["sample"]);
  await tick();
  check(join, "keeps failed join editable", () => {
    assert.match(read().html, /Unavailable/);
    assert.deepEqual(calls, [["join", "sample"]]);
  });
  desk.team.join = record("join", Promise.resolve({ ok: true, message: "Done" }));
  dispatch(text(read(), "Join"), "join", ["sample"]);
  await tick();
  check(join, "closes only after successful join", () => assert.deepEqual(calls, [["join", "sample"], ["joined"]]));
});

await scenario(async () => {
  const root = find(chatRow(), row => row.props.onDragStart);
  const dataTransfer = { setData: record("drag") };
  calls.length = 0;
  root.props.onDragStart({ dataTransfer });
  check(root, "drags this chat with move semantics", () => {
    assert.deepEqual(calls, [["drag", "text/workhorse-chat", chat.id]]);
    assert.equal(dataTransfer.effectAllowed, "move");
  });
  const open = find(chatRow(), r => r.props.onDoubleClick);
  dispatch(open, "selectSession", [chat.id]);
  const workers = label(chatRow(), "Show 2 worker chats");
  calls.length = 0;
  workers.props.onClick(ev);
  check(workers, "expands worker history", () => assert.deepEqual(calls, [["toggle"]]));
  open.props.onDoubleClick(ev);
  const title = v => find(v, r => r.tag === "input");
  edit(chatRow, title, "Renamed");
  const formRow = find(chatRow(), r => r.tag === "form");
  calls.length = 0;
  formRow.props.onSubmit(ev);
  check(formRow, "commits title to its original chat", () => assert.deepEqual(calls, [["renameSession", chat.id, "Renamed"]]));
});
const rowMenu = session => {
  const read = () => chatRow(session);
  const menu = label(read(), "Chat actions");
  menu.props.onClick(ev);
  check(menu, "opens actions", () => assert.equal(label(read(), "Chat actions").props["aria-expanded"], true));
  return read;
};
await scenario(async () => {
  const read = rowMenu(chat);
  dispatch(text(read(), "Fork chat"), "forkFrom", ["msg", chat.id]);
  rowMenu(chat);
  openForm(read(), "Move to", read, "Beta");
  dispatch(text(read(), "Beta"), "moveSession", [chat.id, "beta"]);
  rowMenu(chat);
  dispatch(text(read(), "Archive"), "archiveSession", [chat.id, true]);
  dispatch(text(rowMenu({ ...chat, archivedAt: 1 })(), "Unarchive"), "archiveSession", [chat.id, false]);
  rowMenu(chat);
  openForm(read(), "Delete", read, "Delete for good");
  dispatch(text(read(), "Delete for good"), "deleteSession", [chat.id]);
});
await scenario(async () => {
  const read = rowMenu(chat);
  const item = text(read(), "Rename");
  item.props.onClick();
  check(item, "edits inline", () => assert.ok(find(read(), row => row.tag === "input")));
});
await scenario(async () => {
  const read = rowMenu(chat);
  actions.exportSession = record("exportSession", Promise.resolve({ ok: false, message: "Disk full" }));
  const exp = text(read(), "Export chat");
  dispatch(exp, "exportSession", [chat.id]);
  await tick();
  check(exp, "shows failure and retains retry", () => {
    assert.match(read().html, /Disk full/);
    assert.ok(text(read(), "Export chat"));
  });
  actions.exportSession = record("exportSession", Promise.resolve({ ok: false, canceled: true }));
  dispatch(text(read(), "Export chat"), "exportSession", [chat.id]);
  await tick();
  check(exp, "cancellation closes without an error", () => assert.doesNotMatch(read().html, /Disk full|Export chat/));
});
await scenario(async () => {
  const read = rowMenu(chat);
  openForm(read(), "Delete workers", read, "Delete workers for good");
  dispatch(text(read(), "Delete workers for good"), "deleteWorkers", [chat.id]);
});
await scenario(async () => {
  const read = rowMenu({ ...chat, messages: [] });
  blocked(text(read(), "Fork chat"));
});
delete globalThis.document;

const parent = fixture({ projectId: "alpha", messages: [{id: "task",role:"user",text:"test",createdAt:1}] }).desk.session;
const crew = fixture().desk;
const child = { ...parent, hidden: true, parentId: parent.id, id: "helper", title: "Build", agentRun: { status: "failed", startedAt: 1, finishedAt: 2, isolation: "shared" } };
crew.sessions = [parent, child];
crew.session = parent;
crew.activeSessionId = parent.id;
crew.pending = [];
for(const key of ["resumeAgentRun","retryAgentRun","reassignAgentRun","cancelRun","selectSession","send","respond","stopBackgroundBrowser","cancelScheduledRun"]) {
  crew[key] = record(key, { ok: true, message: "Done" });
}
const tray = () => render(crew,CrewTray);
const activity = () => render(crew,ActivityPanel,{edits:[],stats:{},onOpenFile:record("file"),onClose:record("closePanel")});

crew.settings.llms.codex = { ...crew.settings.llms.codex, enabled:true, connected:true };
const expand = () => {
  const toggle = find(tray(),row => row.props.className === "crew-tray-toggle");
  toggle.props.onClick();
  check(toggle, "expands crew", () => assert.equal(find(tray(), row => row.props.className === "crew-tray-toggle").props["aria-expanded"], true));
};
const dialog = () => {
  const item = find(tray(), row => row.props.className === "crew-tray-worker");
  item.props.onClick();
  check(item, "shows worker dialog", () => assert.ok(label(tray(), "Close worker preview")));
};

const inDialog = (view, name) => find(view, row => row.text === name && !row.props["aria-label"]);
const workerDraft = view => find(view, row => row.props.id === "crew-followup");
function switchProvider(read) {
  const trigger = find(read(), row => row.props["aria-haspopup"] === "menu");
  trigger.props.onClick();
  check(trigger, "lists a connected alternative", () => assert.ok(read().rows.some(r => r.props.role === "menuitem")));
  const choice = read().rows.find(row => row.props.role === "menuitem");
  dispatch(choice, "reassignAgentRun", [child.id, { provider: "codex", model: "gpt-5.6-sol", customBotId: undefined }]);
  check(choice, "closes after reassignment", () => assert.ok(!read().rows.some(r => r.props.role === "menuitem")));
}
await scenario(async () => {
  expand();
  dispatch(label(tray(), "Retry Build"), "retryAgentRun", [child.id]);
  switchProvider(tray);
  dialog();
  dispatch(inDialog(tray(), "Retry"), "retryAgentRun", [child.id]);
  blocked(text(tray(), "Send"));
  edit(tray, workerDraft, " /usage");
  blocked(text(tray(), "Send"));
  edit(tray, workerDraft, "check again");
  crew.send = record("send", false);
  const submit = find(tray(), row => row.tag === "form");
  calls.length = 0;
  submit.props.onSubmit(ev);
  check(submit, "preserves a rejected follow-up", () => {
    assert.equal(workerDraft(tray()).props.value, "check again");
    assert.deepEqual(calls, [["send","check again",{sessionId:child.id}]]);
  });
  crew.send = record("send");
  const draft = workerDraft(tray());
  calls.length = 0;
  draft.props.onKeyDown({ ...ev, ctrlKey: true, key: "Enter" });
  check(draft, "shortcut sends once to selected worker", () => {
    assert.equal(workerDraft(tray()).props.value, "");
    assert.deepEqual(calls, [["send","check again",{sessionId:child.id}]]);
  });
  const back = label(tray(), "Back to crew");
  back.props.onClick();
  check(back, "returns to crew", () => assert.doesNotMatch(tray().html, /<dialog/));
  dialog();
  const close = label(tray(), "Close worker preview");
  close.props.onClick();
  check(close, "closes preview", () => assert.doesNotMatch(tray().html, /<dialog/));
  dialog();
  const modal = find(tray(), row => row.tag === "dialog");
  modal.props.onClick({target: {},currentTarget: {}});
  check(modal, "interior click keeps preview", () => assert.match(tray().html, /<dialog/));
  modal.props.onCancel();
  check(modal, "native cancel clears selected worker", () => assert.doesNotMatch(tray().html, /<dialog/));
  dialog();
  dispatch(text(tray(), "Open chat ↗"), "selectSession", [child.id]);
  const root = label(tray(), "Orchestrator crew");
  root.props.onKeyDown({ ...ev, key: "Escape" });
  check(root, "Escape collapses history", () => assert.equal(find(tray(), r => r.props.className === "crew-tray-toggle").props["aria-expanded"], false));
});
await scenario(async () => {
  dispatch(label(activity(), "Close activity"), "closePanel");
  dispatch(text(activity(), "Open ↗"), "selectSession", [child.id]);
  dispatch(text(activity(), "Retry"), "retryAgentRun", [child.id]);
  switchProvider(activity);
});
await scenario(async () => {
  child.agentRun.status = "interrupted";
  expand();
  dispatch(label(tray(), "Resume Build"), "resumeAgentRun", [child.id]);
  dialog();
  dispatch(inDialog(tray(), "Resume"), "resumeAgentRun", [child.id]);
  dispatch(text(activity(), "Resume"), "resumeAgentRun", [child.id]);
});
await scenario(async () => {
  child.agentRun.status = "running";
  child.status = "needs-input";
  expand();
  dispatch(label(tray(), "Stop Build"), "cancelRun", [child.id]);
  dispatch(text(tray(), "Stop all workers"), "cancelRun", [child.id]);
  dispatch(label(tray(), "Answer Build"), "selectSession", [child.id]);
  expand();
  dialog();
  dispatch(inDialog(tray(), "Stop"), "cancelRun", [child.id]);
  dispatch(inDialog(tray(), "Answer"), "selectSession", [child.id]);
  dispatch(text(activity(), "Answer"), "selectSession", [child.id]);
  dispatch(text(activity(), "Stop"), "cancelRun", [child.id]);
});

crew.pending = [{ id:"request", sessionId:child.id, provider:"grok", tool:"run command", detail:"example", kind:"tool" }];
crew.answerPermission=record("answer");
crew.stopVendorTask=record("stopTask");
crew.dismissVendorTask=record("dismiss");
parent.backgroundBrowsers=[{sessionId:parent.id,id:"browser",name:"Test",mode:"headless",status:"running",startedAt:1}];
parent.vendorTasks=[{id:"tool",sessionId:parent.id,kind:"task",name:"Sample task",status:"running",startedAt:1},{id:"finished",sessionId:parent.id,kind:"task",name:"Older task",status:"completed",startedAt:1}];
child.status="idle";
child.agentRun.status="completed";
parent.planRun = { status: "running", objective: "Sample plan", steps: [{ id: "s", title: "Write", assignedSessionId: child.id, status: "running" }] };
await scenario(async () => {
  for (const [choice, answer] of [["Deny", "deny"], ["Allow once", "once"], ["Allow session", "session"]]) {
    dispatch(text(activity(), choice), "answer", ["request", answer]);
  }
  dispatch(text(activity(), "Open"), "selectSession", [child.id]);
  dispatch(text(activity(), "Build"), "selectSession", [child.id]);
  dispatch(label(render(crew, ChildNeedsPill, { onOpenActivity: record("open") }), "Review subagents waiting for approval or input"), "open");
  dispatch(label(render(crew, ActivityHeaderButton, { open: false, onToggle: record("expand") }), "Open activity"), "expand");
  dispatch(label(render(crew, ActivityHeaderButton, { open: true, onToggle: record("collapse") }), "Close activity"), "collapse");
  blocked(text(activity(), "Stop turn"));
  parent.status = "running";
  dispatch(text(activity(), "Stop turn"), "stopTask", [parent.id, "tool"]);
  dispatch(text(activity(), "Dismiss"), "dismiss", [parent.id, "finished"]);
  const taskStrip = render(crew, VendorTasksStrip, {
    tasks: parent.vendorTasks, onStop: record("stopTask"), onDismiss: record("dismiss"),
  });
  dispatch(label(taskStrip, "Stop turn running Sample task"), "stopTask", ["tool"]);
  dispatch(label(taskStrip, "Dismiss Older task"), "dismiss", ["finished"]);
  const change = { path: "example.ts", name: "example.ts" };
  const changes = render(crew, ActivityPanel, { edits: [change], stats: {}, onOpenFile: record("file") });
  dispatch(text(changes, "example.ts"), "file", [change]);
});
await scenario(async () => {
  window.workhorse.backgroundBrowserStop = record("stopBrowser", Promise.resolve(false));
  const stop = label(activity(), "Stop Test");
  dispatch(stop, "stopBrowser", ["browser"]);
  blocked(label(activity(), "Stop Test"));
  await tick();
  check(stop, "unconfirmed Stop shows a retryable warning", () => assert.match(activity().html, /Could not confirm Stop/));
  window.workhorse.backgroundBrowserStop = record("stopBrowser", Promise.resolve(true));
  dispatch(label(activity(), "Stop Test"), "stopBrowser", ["browser"]);
  await tick();
  check(stop, "retry clears warning after acknowledgement", () => assert.doesNotMatch(activity().html, /Could not confirm Stop/));
});
await scenario(async () => {
  const strip = () => render(crew, BackgroundBrowserStrip, {
    sessions: parent.backgroundBrowsers, onStop: () => Promise.reject(Error("closed")),
  });
  const stop = label(strip(), "Stop Test");
  stop.props.onClick();
  await tick();
  check(stop, "rejected Stop stays visible", () => assert.match(strip().html, /Could not confirm Stop/));
});

const noteDesk = fixture().desk;
const still = { id: "still", name: "sample.png", kind: "image", mimeType: "image/png", data: "test" };
const focus = (image = still) => render(noteDesk, MediaFocus, {
  image, src: "data:,", onDrop: record("attach"), onClose: record("closeMedia"),
});
const openMedia = () => {
  const open = label(focus(), "Open sample.png");
  open.props.onClick();
  check(open, "opens note editor", () => assert.ok(text(focus(), "Done")));
};

const noteInput = v => label(v, "Note for the chat");
function addNote(value) {
  edit(focus, noteInput, value);
  const form = find(focus(), row => row.props.className === "media-focus-compose");
  form.props.onSubmit(ev);
  check(form, "saves note to the visible list", () => {
    assert.equal(noteInput(focus()).props.value,"");
    assert.match(focus().html, /Remove note 1/);
  });
}
await scenario(async () => {
  openMedia();
  addNote("First version");
  const revise = find(focus(), row => row.props.className?.startsWith?.("media-note-edit"));
  revise.props.onClick();
  check(revise, "loads original for editing", () => assert.equal(noteInput(focus()).props.value, "First version"));
  edit(focus, noteInput, "Correction");
  const done = text(focus(), "Done");
  calls.length = 0;
  done.props.onClick();
  await tick();
  check(done, "replaces the original note on Done", () => {
    assert.equal(calls.length, 2);
    assert.equal(calls[0][0], "attach");
    assert.match(calls[0][2].text, /Correction/);
    assert.doesNotMatch(calls[0][2].text, /First version/);
    assert.deepEqual(calls[1], ["closeMedia"]);
  });
});
await scenario(async () => {
  openMedia();
  addNote("Delete me");
  find(focus(), row => row.props.className?.startsWith?.("media-note-edit")).props.onClick();
  const remove = label(focus(), "Remove note 1");
  remove.props.onClick();
  check(remove, "clears pending edits on deletion", () => {
    assert.equal(noteInput(focus()).props.value,"");
    assert.ok(text(focus(), "Add note"));
  });
  dispatch(text(focus(), "Done"), "closeMedia");
});

await scenario(async () => {
  const open = text(focus(), "sample.png");
  open.props.onClick();
  check(open, "title also opens editor", () => assert.ok(text(focus(), "Annotate")));
  blocked(text(focus(), "Add note"));
  const tools = text(focus(), "Annotate");
  tools.props.onClick();
  check(tools, "opens drawing controls", () => assert.equal(text(focus(), "Annotate").props["aria-pressed"], true));
  for (const name of ["circle", "arrow", "box", "draw", "delete", "text"]) {
    const tool = label(focus(), name);
    tool.props.onClick();
    check(tool, "selects " + name, () => assert.equal(label(focus(), name).props["aria-pressed"], true));
  }
  const colorsAndFonts = focus().rows.filter(row => row.props.role === "radio");
  assert.ok(colorsAndFonts.length >= 5);
  for (const row of colorsAndFonts) {
    row.props.onClick();
    check(row, "applies " + row.label, () => assert.equal(label(focus(), row.label).props["aria-checked"], true));
  }
  const toggle = text(focus(), "Prefix");
  toggle.props.onClick();
  check(toggle, "opens prefix fields", () => assert.equal(text(focus(), "Prefix").props["aria-pressed"], true));
  for (const row of focus().rows.filter(row => row.props.placeholder === "Prefix")) {
    edit(focus, v => label(v, row.label), "Meaning of " + row.label);
  }
  const prefixes = label(focus(), "Prefixes");
  let prevented = false;
  prefixes.props.onSubmit({ preventDefault: () => { prevented = true; } });
  check(prefixes, "keeps the editor open on Enter", () => assert.equal(prevented, true));
  text(focus(), "Annotate").props.onClick();
  addNote("before");
  find(focus(), row => row.props.className?.startsWith?.("media-note-edit")).props.onClick();
  edit(focus, noteInput, "after");
  const save = text(focus(), "Save");
  find(focus(), row => row.props.className === "media-focus-compose").props.onSubmit(ev);
  check(save, "Save form replaces the selected note", () => {
    assert.doesNotMatch(focus().html, /Remove note 2/);
    assert.match(focus().html, /after/);
  });
  dispatch(label(focus(), "Close"), "closeMedia");
});
await scenario(async () => {
  const clip = () => focus({ ...still, kind: "video", name: "sample.mp4", mimeType: "video/mp4" });
  label(clip(), "Open sample.mp4").props.onClick();
  const audio = text(clip(), "Audio");
  audio.props.onClick();
  check(audio, "opens track controls", () => assert.equal(text(clip(), "Audio").props["aria-pressed"], true));
  edit(clip, noteInput, "Wait for duration");
  blocked(text(clip(), "Add note"));
});

const builder = fixture().desk;
let connection = { name:"", color:"", apiKey:"", baseUrl:"", model:"", models:[], discovered:Array.from({length:32},(_,i) => "desk-test-"+(i+1)), contextWindow:128000 };
const formRead = () => render(builder, BotForm, { value: connection, onChange: patch=>{connection={...connection,...patch};} });
const providerBox = view => view.rows.find(row=>row.tag==="select");
await scenario(async () => {
  edit(formRead, v => field(v, "Bot name"), "Account");
  edit(formRead, v => find(v, r => r.props.placeholder === "model-id" && !r.props["aria-label"]), "example");
  edit(formRead, v => field(v,"https://api.example.com"), "https://example.invalid");
  edit(formRead, v => find(v,r => r.props.type === "number"), 8192);
  edit(formRead, v => find(v,r => r.props.type === "password"), "fixture");
  const more = text(formRead(), "Show all 32");
  more.props.onClick();
  check(more, "reveals all models", () => assert.ok(text(formRead(), "Show less")));
  text(formRead(), "Show less").props.onClick();
  check(more, "returns to the short list", () => assert.ok(text(formRead(), "Show all 32")));
  edit(formRead, v => field(v,"Search models"), "desk-test-32");
  const chip = label(formRead(), "desk-test-32");
  chip.props.onClick();
  check(chip, "approves only the selected model", () => assert.deepEqual(connection.models, ["desk-test-32"]));
  edit(formRead, v => label(v,"Model id"), "another");
  edit(formRead, v => label(v,"Model address"), "https://elsewhere.invalid");
  edit(formRead, v => label(v,"Model context"), "16384");
  const add = text(formRead(), "Add");
  add.props.onClick();
  check(add, "retains model-specific address and context", () => {
    assert.deepEqual(connection.endpoints.another,{baseUrl:"https://elsewhere.invalid",contextWindow:16384});
    assert.ok(connection.models.includes("another"));
  });
  blocked(text(formRead(), "Add"));
});
await scenario(async () => {
  connection = {name:"",color:"",apiKey:"",baseUrl:"",model:"",models:[]};
  edit(formRead, providerBox, "deepseek");
  const before = connection.model;
  const models = v => v.rows.filter(r => r.tag === "select")[1];
  const offered = models(formRead()).props.children.map(item=>item.props.value).find(id=>id!==before);
  edit(formRead, models, offered);
  assert.ok(connection.models.includes(before));
  edit(formRead, providerBox, "");
  edit(formRead, v => find(v, r => r.props.placeholder === "model-id" && !r.props["aria-label"]), "local");
  edit(formRead, v => label(v,"Model id"), "local");
  blocked(text(formRead(), "Add"));
});

await scenario(async () => {
  const read = () => render(builder, AddBot);
  builder.refreshCustomLogin = record("refreshLogin");
  builder.closeAddBot = record("closeAdd");
  dispatch(text(read(), "Back"), "closeAdd");
  const choice = find(read(), r => r.text.includes("Your own API"));
  choice.props.onClick();
  check(choice, "opens the manual connection form", () => assert.ok(text(read(), "Test API")));
  blocked(text(read(), "Create"));
  builder.probeCustomDraft = async () => { throw Error("offline"); };
  const test = text(read(), "Test API");
  test.props.onClick();
  blocked(text(read(), "Test API"));
  await tick();
  check(test, "rejected API test releases the button", () => {
    assert.match(read().html, /Could not test the connection/);
    assert.equal(text(read(), "Test API").props.disabled, false);
  });
  Object.assign(builder.settings.llms.custom, {name:"Sample",baseUrl:"https://example.invalid",apiKey:"fixture",model:"demo",tested:true});
  builder.createCustomBot = record("create", null);
  dispatch(text(read(), "Create"), "create");
  builder.createCustomBot = record("create", "new");
  const create = text(read(), "Create");
  calls.length = 0;
  create.props.onClick();
  check(create, "closes after returning a new id", () => assert.deepEqual(calls,[["create"],["closeAdd"]]));
  openForm(read(), "Back", read, "Back");
});
await scenario(async () => {
  const read = () => settings("llms");
  desk.settings.customBots = [{ id:"bot", model:"try-a", models:["try-b"], name:"Demo", baseUrl:"https://example.invalid", enabled:true, color:"#fff" }];
  desk.updateCustomBot = (id, patch) => {
    assert.equal(id, "bot");
    Object.assign(desk.settings.customBots[0], patch);
  };
  desk.deleteCustomBot = record("deleteBot");
  const card = find(read(), r => r.text.startsWith("Demo try-a"));
  card.props.onClick();
  check(card, "opens the selected bot", () => assert.ok(text(read(), "Test API")));
  edit(read, v => label(v, "Routing role"), "test");
  assert.equal(desk.settings.customBots[0].routingProfile.autoRoute, false);
  edit(read, v => label(v, "Routing role"), "family");
  const boxes = checksIn(read());
  assert.ok(boxes.length >= 5);
  for (let i = 0; i < 5; i++) {
    const box = checksIn(read())[i];
    edit(read, v => checksIn(v)[i], !box.props.checked);
  }
  const profile = desk.settings.customBots[0].routingProfile;
  assert.equal(profile.intelligence, undefined);
  assert.deepEqual(Object.keys(profile.inputs).sort(), ["audio","documents","images","video"]);
  desk.probeCustomBot = record("probe", Promise.resolve({ok:false,message:"Try again later"}));
  const probe = text(read(), "Test API");
  dispatch(probe, "probe", ["bot"]);
  await tick();
  check(probe, "shows API test result", () => assert.match(read().html, /Try again later/));
  openForm(read(), "Delete", read, "Delete bot for good");
  openForm(read(), "Cancel", read, "Delete");
  openForm(read(), "Delete", read, "Delete bot for good");
  dispatch(text(read(), "Delete bot for good"), "deleteBot", ["bot"]);
});

process.stdout.write(JSON.stringify(results()) + "\n");
