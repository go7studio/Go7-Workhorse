// Run with node --import tsx scripts/verify-controls.mjs. Instrument only
// this process and only while loading fixtures. Each returned handler comes
// from an intrinsic element that React actually included in its HTML.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import React from "react";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { StoreContext, StoreRuntimeContext } from "../src/lib/store-context.ts";
import { normalizeSettings } from "../src/lib/settings.ts";
import { normalizeSession } from "../src/lib/session.ts";

const root = new URL("../", import.meta.url);
const files = new Map();
let nodes = [];
const seen = new Set();
const checks = [];
// Static markup has no mounted component after a render. For tests of a
// disclosure, replay the local state written by its handler into a fresh
// render of the same fixture. This does not simulate effects, focus, DOM
// interaction or React's client scheduler.
let replay;
function fixtureState(initial) {
  const [value, update] = React.useState(initial);
  const id = React.useId();
  const branch = replay;
  if (!branch) return [value, update];
  if (!branch.has(id)) branch.set(id, value);
  return [branch.get(id), next => {
    branch.set(id, typeof next === "function" ? next(branch.get(id)) : next);
  }];
}

function fixtureRef(value) {
  return fixtureState(() => ({ current: value }))[0];
}

let effects;
function fixtureEffect(effect, deps) {
  effects.push({ effect, deps });
  React.useEffect(effect, deps);
}

export function effectFor(view, name) {
  const found = view.effects.filter(row => row.effect.toString().includes(name));
  assert.equal(found.length, 1, name);
  return found[0];
}

export async function scenario(run) {
  replay = new Map();
  try { await run(); } finally { replay = undefined; }
}

const runtime = (tag, props, key, many, info) => {
  const create = many ? jsxs : jsx;
  if (typeof tag !== "string" || !info) return create(tag, props, key);
  const { file, source } = files.get(info.fileName);
  const start = source.getPositionOfLineAndCharacter(info.lineNumber - 1, info.columnNumber - 1);
  const offset = ts.skipTrivia(source.text, start);
  assert.equal(source.text[offset], "<", file + ":" + info.lineNumber);
  const { line, character } = source.getLineAndCharacterOfPosition(offset);
  const id = file + ":" + (line + 1) + ":" + (character + 1);
  const index = nodes.push({ tag, props, id }) - 1;
  return create(tag, { ...props, "data-check": index }, key);
};

export async function loadControls(watch) {
  const urls = new Map(watch.map(file => [new URL(file, root).href, file]));
  const hook = registerHooks({
    load(url, context, next) {
      if (url.endsWith(".png")) return { format: "module", shortCircuit: true, source: 'export default ""' };
      const file = urls.get(url);
      if (!file) return next(url, context);
      const text = readFileSync(new URL(url), "utf8");
      files.set(file, { file, source: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true) });
      const output = ts.transpileModule(text, { fileName: file, compilerOptions: {
        jsx: ts.JsxEmit.ReactJSXDev, module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022, isolatedModules: true,
      }}).outputText;
      // Portals are inline only in the static fixture. Native bounds, layering
      // and outside clicks still require the installed Dev window.
      const source = output
        .replace(/^import \{ createPortal \} from "react-dom";/m, "const createPortal = node => node;")
        .replace(/^import \{([^}]*)\} from "react";/m, (_, names) => {
          const keep = [], inject = [];
          for (const name of names.split(",").map(item => item.trim()).filter(Boolean)) {
            if (name === "useState") inject.push("const useState = globalThis.__deskFixture.fixtureState;");
            else if (name === "useRef") inject.push("const useRef = globalThis.__deskFixture.fixtureRef;");
            else if (name === "useEffect") inject.push("const useEffect = globalThis.__deskFixture.fixtureEffect;");
            else keep.push(name);
          }
          return 'import { ' + keep.join(", ") + ' } from "react"; ' + inject.join(" ");
        })
        .replace(/^import \{[^}]*jsxDEV[^}]*\} from "react\/jsx-dev-runtime";/m,
          "const { runtime: _jsxDEV, Fragment: _Fragment } = globalThis.__deskFixture;");
      assert.notEqual(source, output, file);
      return { format: "module", shortCircuit: true, source };
    },
  });
  globalThis.__deskFixture = { runtime, Fragment, fixtureState, fixtureEffect, fixtureRef };
  try {
    const loaded = {};
    for (const url of urls.keys()) Object.assign(loaded, await import(url));
    return loaded;
  } finally {
    hook.deregister();
    delete globalThis.__deskFixture;
  }
}

export function fixture(session = {}, settings = {}) {
  const chat = normalizeSession({ id: "chat", title: "Sample", provider: "grok", model: "grok-4.7", messages: [], ...session });
  const calls = [];
  const record = (method, result) => (...args) => {
    calls.push([method, ...args]);
    return result;
  };
  const desk = {
    settings: normalizeSettings(settings), session: chat, sessions: [chat], projects: [],
    activeSessionId: chat.id, usage: [], customPlans: {}, vendorPlanKnown: {}, watchPermits: {}, watchDayMarks: {}, customPlanKnown: {}, settingsSection: "profile",
    folderExists: () => true, team: { enabled: false }, deskSkills: [], agentRuntimes: [], agentCatalog: [], theme: "system",
  };
  return { desk, calls, record };
}

function caption(value) {
  if (Array.isArray(value)) return value.map(caption).join(" ");
  if (React.isValidElement(value)) return caption(value.props.children);
  return ["number","string"].includes(typeof value) ? String(value) : "";
}

export function render(desk, component, props = {}) {
  nodes = [];
  effects = [];
  const context = { getSnapshot: () => desk, subscribe: () => () => {} };
  const el = React.createElement;
  const html = renderToStaticMarkup(el(StoreContext.Provider, { value: desk },
    el(StoreRuntimeContext.Provider, { value: context }, el(component, props))));
  const rows = [];
  for (const match of html.matchAll(/data-check="(\d+)"/g)) {
    const row = nodes[Number(match[1])];
    seen.add(row.id);
    const p = row.props;
    if (!Object.keys(p).some(k => /^on[A-Z]/.test(k)) && !/^(button|input|select|textarea|form|summary|a)$/.test(row.tag)) continue;
    row.text = caption(p.children).trim().replace(/\s+/g, " ");
    row.label = p["aria-label"] ?? p.title ?? row.text;
    rows.push(row);
  }
  return { rows, html, effects };
}

export function find(view, match) {
  const rows = view.rows.filter(match);
  assert.equal(rows.length, 1, "Expected one match for " + match + ", got " + rows.length);
  return rows[0];
}

export function check(row, effect, verify) {
  assert.equal(verify(), undefined);
  checks.push({ id: row.id, effect });
}

export function results() {
  return { seen: [...seen], checks };
}
