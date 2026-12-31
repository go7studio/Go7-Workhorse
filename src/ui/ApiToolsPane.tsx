import { useState } from "react";
import {
  API_TOOL_PRESETS,
  apiToolAttached,
  apiToolEnabled,
  apiToolPresetDraft,
  normalizeApiTool,
} from "../lib/api-tools";
import { mcpRuntimeChoices } from "../lib/mcp-servers";
import { useStore } from "../lib/store";
import type { ApiToolAction, ApiToolAuthScheme, ApiToolConfig, ApiToolMethod, McpRuntimeId } from "../lib/types";

type ActionDraft = {
  name: string;
  description: string;
  method: ApiToolMethod;
  path: string;
  defaultBodyText: string;
  saveBinaryOutput: boolean;
};

type ApiToolEditorState = {
  editingId: string | null;
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  authScheme: ApiToolAuthScheme;
  authHeaderName: string;
  apiKey: string;
  lovartAccessKey: string;
  lovartSecretKey: string;
  credentialId?: string;
  clearSavedKey: boolean;
  enabled: boolean;
  everyRuntime: boolean;
  runtimeIds: McpRuntimeId[];
  actions: ActionDraft[];
};

function actionToDraft(action: ApiToolAction): ActionDraft {
  return {
    name: action.name,
    description: action.description ?? "",
    method: action.method,
    path: action.path,
    defaultBodyText: action.defaultBody ? JSON.stringify(action.defaultBody) : "",
    saveBinaryOutput: action.saveBinaryOutput === true,
  };
}

function editorFromConfig(tool: ApiToolConfig, editingId: string | null): ApiToolEditorState {
  return {
    editingId,
    id: tool.id,
    name: tool.name,
    description: tool.description ?? "",
    baseUrl: tool.baseUrl,
    authScheme: tool.authScheme ?? "bearer",
    authHeaderName: tool.authHeaderName ?? "",
    apiKey: "",
    lovartAccessKey: "",
    lovartSecretKey: "",
    credentialId: tool.credentialId,
    clearSavedKey: false,
    enabled: tool.enabled !== false,
    everyRuntime: tool.runtimeIds === undefined,
    runtimeIds: tool.runtimeIds ? [...tool.runtimeIds] : [],
    actions: (tool.actions.length > 0 ? tool.actions : [{ name: "call", description: "", method: "POST" as const, path: "/" }]).map(actionToDraft),
  };
}

function parseActionDrafts(drafts: ActionDraft[]): { actions?: ApiToolAction[]; error?: string } {
  const actions: ApiToolAction[] = [];
  const seen = new Set<string>();
  for (const draft of drafts) {
    const name = draft.name.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) return { error: `Duplicate action name "${name}".` };
    seen.add(key);
    let defaultBody: Record<string, unknown> | undefined;
    const rawBody = draft.defaultBodyText.trim();
    if (rawBody) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return { error: `Default JSON body for action "${name}" is invalid JSON.` };
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { error: `Default JSON body for action "${name}" must be a JSON object.` };
      }
      defaultBody = parsed as Record<string, unknown>;
    }
    actions.push({
      name,
      description: draft.description.trim(),
      method: draft.method,
      path: draft.path.trim() || "/",
      ...(defaultBody ? { defaultBody } : {}),
      ...(draft.saveBinaryOutput ? { saveBinaryOutput: true } : {}),
    });
  }
  if (actions.length === 0) return { error: "Add at least one action endpoint." };
  return { actions };
}

function buildConfigFromEditor(editor: ApiToolEditorState): { config?: ApiToolConfig; error?: string } {
  const name = editor.name.trim();
  if (!name) return { error: "Enter a tool name." };
  const parsedActions = parseActionDrafts(editor.actions);
  if (parsedActions.error || !parsedActions.actions) return { error: parsedActions.error ?? "Invalid actions." };
  if (editor.authScheme === "header" && !editor.authHeaderName.trim()) {
    return { error: "Enter a custom header name." };
  }
  let nextApiKey = editor.apiKey.trim();
  if (editor.authScheme === "lovart-hmac") {
    const ak = editor.lovartAccessKey.trim();
    const sk = editor.lovartSecretKey.trim();
    if ((ak && !sk) || (!ak && sk)) {
      return { error: "Enter both Lovart Access Key and Secret Key." };
    }
    if (ak && sk) nextApiKey = `${ak}:${sk}`;
  }
  const credentialId = editor.clearSavedKey ? undefined : editor.credentialId;
  const candidate: ApiToolConfig = {
    id: editor.id,
    name,
    description: editor.description.trim(),
    baseUrl: editor.baseUrl.trim(),
    authScheme: editor.authScheme,
    ...(editor.authScheme === "header" ? { authHeaderName: editor.authHeaderName.trim() } : {}),
    apiKey: nextApiKey,
    ...(credentialId && !nextApiKey ? { credentialId } : {}),
    enabled: editor.enabled,
    ...(editor.everyRuntime ? {} : { runtimeIds: editor.runtimeIds }),
    actions: parsedActions.actions,
  };
  const normalized = normalizeApiTool(candidate);
  if (!normalized) {
    return { error: "Enter a valid HTTPS (or local loopback HTTP) base URL." };
  }
  return { config: normalized };
}

export function ApiToolsPane() {
  const store = useStore();
  const tools = store.settings.apiTools ?? [];
  const runtimes = mcpRuntimeChoices(store.settings.customBots);
  const [editor, setEditor] = useState<ApiToolEditorState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteOk, setNoteOk] = useState<boolean | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openPreset = (presetId: string) => {
    setEditor(editorFromConfig(apiToolPresetDraft(presetId), null));
    setNote("");
    setNoteOk(null);
  };

  const toggleRuntime = (runtimeId: McpRuntimeId) => {
    setEditor((current) => {
      if (!current) return current;
      const has = current.runtimeIds.includes(runtimeId);
      return {
        ...current,
        runtimeIds: has ? current.runtimeIds.filter((id) => id !== runtimeId) : [...current.runtimeIds, runtimeId],
      };
    });
  };

  const updateAction = (index: number, patch: Partial<ActionDraft>) => {
    setEditor((current) => {
      if (!current) return current;
      return {
        ...current,
        actions: current.actions.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
      };
    });
  };

  const saveEditor = async () => {
    if (!editor) return;
    const built = buildConfigFromEditor(editor);
    if (!built.config) {
      setNote(built.error ?? "Invalid configuration.");
      setNoteOk(false);
      return;
    }
    const config = built.config;
    const duplicate = tools.some(
      (item) => item.id !== editor.editingId && item.name.trim().toLowerCase() === config.name.trim().toLowerCase(),
    );
    if (duplicate) {
      setNote(`An API tool named "${config.name}" already exists.`);
      setNoteOk(false);
      return;
    }
    setSaving(true);
    try {
      const next = editor.editingId
        ? tools.map((item) => (item.id === editor.editingId ? config : item))
        : [...tools, config];
      await store.setApiTools(next);
      setEditor(null);
      setNote(`${config.name} saved.`);
      setNoteOk(true);
    } catch {
      setEditor(current => current === editor ? { ...current, editingId: config.id } : current);
      setNote("The change is active here, but saving was not confirmed. Try Save again.");
      setNoteOk(false);
    } finally {
      setSaving(false);
    }
  };

  const updateList = async (next: ApiToolConfig[], message: string) => {
    setNote("");
    try {
      await store.setApiTools(next);
      setConfirmDeleteId(null);
      setNote(message);
      setNoteOk(true);
    } catch {
      setNote("Could not confirm the tool change. Check the list and try again.");
      setNoteOk(false);
    }
  };

  const testToolConfig = async (tool: ApiToolConfig) => {
    setTestingId(tool.id);
    setNote("");
    setNoteOk(null);
    try {
      const result = await store.testApiTool(tool);
      setNote(result.message);
      setNoteOk(result.ok);
    } catch {
      setNote("Test failed. Try again.");
      setNoteOk(false);
    } finally {
      setTestingId(null);
    }
  };

  const testDraft = async () => {
    if (!editor) return;
    const built = buildConfigFromEditor(editor);
    if (!built.config) {
      setNote(built.error ?? "Invalid configuration.");
      setNoteOk(false);
      return;
    }
    await testToolConfig(built.config);
  };

  if (editor) {
    const hasSavedKey = Boolean(editor.credentialId && !editor.clearSavedKey);
    return (
      <section className="mcp-settings api-tools-settings" aria-label="Edit API tool">
        <div className="link-head">
          <div>
            <strong>{editor.editingId ? editor.name : "New API tool"}</strong>
            <p className="row-meta">
              Non-LLM tool connector (art, media, or utility REST API). Exposed as a tool — never placed in LLM pickers or Auto routing.
            </p>
          </div>
          <button
            className="tiny"
            type="button"
            onClick={() => {
              setEditor(null);
              setNote("");
              setNoteOk(null);
            }}
          >
            Back
          </button>
        </div>

        <div className="bot-form-grid mcp-form-grid">
          <label>
            <span>Name</span>
            <input
              value={editor.name}
              onChange={(event) => setEditor((cur) => (cur ? { ...cur, name: event.target.value } : cur))}
              placeholder="Lovart"
            />
          </label>
          <label>
            <span>Base URL</span>
            <input
              value={editor.baseUrl}
              onChange={(event) => setEditor((cur) => (cur ? { ...cur, baseUrl: event.target.value } : cur))}
              placeholder="https://lgw.lovart.ai"
            />
          </label>
          <label className="mcp-wide-field">
            <span>Description</span>
            <input
              value={editor.description}
              onChange={(event) => setEditor((cur) => (cur ? { ...cur, description: event.target.value } : cur))}
              placeholder="Art & image generation API tool"
            />
          </label>
          <label>
            <span>Auth scheme</span>
            <select
              value={editor.authScheme}
              onChange={(event) =>
                setEditor((cur) => (cur ? { ...cur, authScheme: event.target.value as ApiToolAuthScheme } : cur))
              }
            >
              <option value="bearer">Authorization: Bearer</option>
              <option value="x-api-key">x-api-key header</option>
              <option value="header">Custom header</option>
              <option value="lovart-hmac">Lovart AK/SK (HMAC-SHA256)</option>
            </select>
          </label>
          {editor.authScheme === "header" ? (
            <label>
              <span>Header name</span>
              <input
                value={editor.authHeaderName}
                onChange={(event) =>
                  setEditor((cur) => (cur ? { ...cur, authHeaderName: event.target.value } : cur))
                }
                placeholder="xi-api-key"
              />
            </label>
          ) : (
            <div />
          )}
          {editor.authScheme === "lovart-hmac" ? (
            <>
              <label>
                <span>Access key (LOVART_ACCESS_KEY)</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={editor.lovartAccessKey}
                  onChange={(event) =>
                    setEditor((cur) => (cur ? { ...cur, lovartAccessKey: event.target.value, clearSavedKey: false } : cur))
                  }
                  placeholder={hasSavedKey ? "Saved in vault — enter both to replace" : "Paste Access Key…"}
                />
              </label>
              <label>
                <span>Secret key (LOVART_SECRET_KEY)</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={editor.lovartSecretKey}
                  onChange={(event) =>
                    setEditor((cur) => (cur ? { ...cur, lovartSecretKey: event.target.value, clearSavedKey: false } : cur))
                  }
                  placeholder={hasSavedKey ? "Saved in vault — enter both to replace" : "Paste Secret Key…"}
                />
              </label>
            </>
          ) : (
            <label className="mcp-wide-field">
              <span>API key (stored encrypted in OS credential vault)</span>
              <input
                type="password"
                autoComplete="off"
                value={editor.apiKey}
                onChange={(event) =>
                  setEditor((cur) => (cur ? { ...cur, apiKey: event.target.value, clearSavedKey: false } : cur))
                }
                placeholder={hasSavedKey ? "Key saved in vault — leave blank to keep" : "Paste API key…"}
              />
            </label>
          )}
        </div>

        {hasSavedKey ? (
          <div className="actions">
            <button
              className="tiny"
              type="button"
              onClick={() => setEditor((cur) => (cur ? { ...cur, clearSavedKey: true, apiKey: "" } : cur))}
            >
              Clear saved key
            </button>
          </div>
        ) : null}

        <fieldset className="mcp-scope">
          <legend>Available to</legend>
          <label className="check-row">
            <input
              type="checkbox"
              checked={editor.everyRuntime}
              onChange={(event) =>
                setEditor((cur) => (cur ? { ...cur, everyRuntime: event.target.checked } : cur))
              }
            />
            <span>Every runtime</span>
          </label>
          {!editor.everyRuntime ? (
            <div className="mcp-check-grid">
              {runtimes.map((runtime) => (
                <label className="check-row" key={runtime.id}>
                  <input
                    type="checkbox"
                    checked={editor.runtimeIds.includes(runtime.id)}
                    onChange={() => toggleRuntime(runtime.id)}
                  />
                  <span>{runtime.label}</span>
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>

        <fieldset className="mcp-scope">
          <legend>Actions</legend>
          <div className="api-tools-actions-list">
            {editor.actions.map((action, index) => (
              <div className="api-tool-action-card" key={`${index}-${action.name}`}>
                <div className="api-tool-action-row">
                  <input
                    aria-label="Action name"
                    value={action.name}
                    onChange={(event) => updateAction(index, { name: event.target.value })}
                    placeholder="generate_image"
                  />
                  <select
                    aria-label="HTTP method"
                    value={action.method}
                    onChange={(event) => updateAction(index, { method: event.target.value as ApiToolMethod })}
                  >
                    <option value="POST">POST</option>
                    <option value="GET">GET</option>
                    <option value="PUT">PUT</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                  <input
                    aria-label="Endpoint path"
                    value={action.path}
                    onChange={(event) => updateAction(index, { path: event.target.value })}
                    placeholder="/images/generations"
                  />
                  {editor.actions.length > 1 ? (
                    <button
                      className="tiny"
                      type="button"
                      onClick={() =>
                        setEditor((cur) =>
                          cur ? { ...cur, actions: cur.actions.filter((_, idx) => idx !== index) } : cur,
                        )
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <input
                  aria-label="Action description"
                  value={action.description}
                  onChange={(event) => updateAction(index, { description: event.target.value })}
                  placeholder="What this action generates or does"
                />
                <div className="api-tool-action-extra">
                  <input
                    aria-label="Default JSON body"
                    value={action.defaultBodyText}
                    onChange={(event) => updateAction(index, { defaultBodyText: event.target.value })}
                    placeholder='Optional default JSON body, e.g. {"model":"image-01"}'
                  />
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={action.saveBinaryOutput}
                      onChange={(event) => updateAction(index, { saveBinaryOutput: event.target.checked })}
                    />
                    <span>Save binary file</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="actions">
            <button
              className="tiny"
              type="button"
              onClick={() =>
                setEditor((cur) =>
                  cur
                    ? {
                        ...cur,
                        actions: [
                          ...cur.actions,
                          { name: "", description: "", method: "POST", path: "/", defaultBodyText: "", saveBinaryOutput: false },
                        ],
                      }
                    : cur,
                )
              }
            >
              Add action
            </button>
          </div>
        </fieldset>

        {note ? <p className={`row-meta${noteOk === false ? " error-text" : ""}`}>{note}</p> : null}
        <div className="actions">
          <button
            className="tiny"
            type="button"
            disabled={testingId === editor.id}
            onClick={() => void testDraft()}
          >
            {testingId === editor.id ? "Testing…" : "Test"}
          </button>
          <button className="tiny primary" type="button" disabled={saving} onClick={() => void saveEditor()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mcp-settings api-tools-settings" aria-label="External API tools">
      <div className="link-head">
        <div>
          <strong>API tools</strong>
          <p className="row-meta">
            Connect non-LLM generating APIs (Lovart art, MiniMax media, Fal.ai, ElevenLabs, custom REST). Stored encrypted and exposed as tools — never added to LLM pickers or Auto routing.
          </p>
        </div>
      </div>

      <div className="api-tool-presets" role="group" aria-label="Add API tool preset">
        {API_TOOL_PRESETS.map((preset) => (
          <button
            key={preset.id}
            className="tiny"
            type="button"
            title={preset.hint}
            onClick={() => openPreset(preset.id)}
          >
            + {preset.name}
          </button>
        ))}
      </div>

      {tools.length === 0 ? (
        <p className="row-meta">No external API tools connected yet.</p>
      ) : (
        <ul className="mcp-server-list">
          {tools.map((tool) => {
            const on = apiToolEnabled(tool);
            const hasKey = apiToolAttached(tool);
            const scope =
              tool.runtimeIds === undefined
                ? "Every runtime"
                : `${tool.runtimeIds.length} runtime${tool.runtimeIds.length === 1 ? "" : "s"}`;
            const actionCount = `${tool.actions.length} action${tool.actions.length === 1 ? "" : "s"}`;
            return (
              <li className="mcp-server-row" key={tool.id}>
                <div>
                  <strong>{tool.name}</strong>
                  <span className="row-meta">
                    {on ? "On" : "Off"} · {hasKey ? "Key in vault" : "Key needed"} · {scope} · {actionCount}
                  </span>
                </div>
                <div className="actions">
                  <button
                    className="tiny"
                    type="button"
                    onClick={() =>
                      void updateList(
                        tools.map((item) =>
                          item.id === tool.id ? { ...item, enabled: item.enabled !== false ? false : true } : item,
                        ),
                        tool.name + (tool.enabled === false ? " enabled." : " disabled."),
                      )
                    }
                  >
                    {on ? "Disable" : "Enable"}
                  </button>
                  <button
                    className="tiny"
                    type="button"
                    disabled={testingId === tool.id}
                    onClick={() => void testToolConfig(tool)}
                  >
                    {testingId === tool.id ? "Testing…" : "Test"}
                  </button>
                  <button
                    className="tiny"
                    type="button"
                    onClick={() => {
                      setEditor(editorFromConfig(tool, tool.id));
                      setNote("");
                      setNoteOk(null);
                    }}
                  >
                    Edit
                  </button>
                  {confirmDeleteId === tool.id ? (
                    <button
                      className="tiny danger"
                      type="button"
                      onClick={() => {
                        void updateList(tools.filter(item => item.id !== tool.id), tool.name + " deleted.");
                      }}
                    >
                      Delete for good
                    </button>
                  ) : (
                    <button className="tiny" type="button" onClick={() => setConfirmDeleteId(tool.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {note ? <p className={`row-meta${noteOk === false ? " error-text" : ""}`}>{note}</p> : null}
    </section>
  );
}
