// Enumerate authored controls and shared component placements. This is a test
// backlog. No source entry is automatically promoted to a verified effect.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => readFileSync(path.join(root, file), "utf8");
const lines = file => read(file).split(/\r?\n/);
const json = name => JSON.parse(read("eval/" + name + ".json"));
const controls = [], placements = [], features = [];
const native = new Set(["button", "select", "input", "textarea", "form", "summary", "a"]);
const roles = /^(button|tab|switch|checkbox|radio|menuitem|option|slider|textbox|combobox|link|treeitem|spinbutton|separator)$/;
const action = /^on(Click|Change|Input|Submit|Key|Pointer|MouseDown|Drag|Drop|DoubleClick|AuxClick|ContextMenu|Touch|Paste|Toggle|Select|Wheel|Blur|Focus)/;
function files(dir) {
  for (const entry of readdirSync(path.join(root, dir), {withFileTypes:true}).sort((a,b) => a.name.localeCompare(b.name))) {
    const file = dir + "/" + entry.name;
    if (entry.isDirectory()) files(file);
    else if (/\.tsx?$/.test(file) && !file.endsWith(".d.ts")) scan(file);
  }
}
function scan(file) {
  const text = read(file);
  if (!file.endsWith(".tsx") && !text.includes("createElement")) return;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  function visit(node, owner) {
    if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && node.name) {
      const name = node.name.getText(source);
      if (/^[A-Z]/.test(name) || ts.isFunctionDeclaration(node)) owner = name;
    }
    const entry = () => {
      const {line,character} = source.getLineAndCharacterOfPosition(node.getStart(source));
      return {id:file + ":" + (line+1) + ":" + (character+1),owner};
    };
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const attrs = new Map(node.attributes.properties.map(prop =>
        ts.isJsxAttribute(prop) ? [prop.name.getText(source), prop.initializer] : ["...",null]));
      const value = key => !attrs.has(key) ? undefined : ts.isStringLiteral(attrs.get(key) ?? {}) ? attrs.get(key).text : "(dynamic)";
      const events = [...attrs.keys()].filter(key=>action.test(key));
      const role = value("role");
      const caption = ts.isJsxElement(node.parent) ? node.parent.children.filter(ts.isJsxText).map(child=>child.text.trim()).join(" ").trim() : "";
      const label = value("aria-label") ?? value("title") ?? value("label") ?? (caption || undefined);
      const row = {...entry(),tag,events,role,label,spread:attrs.has("...") || undefined};
      if (/^[A-Z]/.test(tag)) placements.push(row);
      else if (native.has(tag) || events.length || roles.test(role) || role === "(dynamic)" || row.spread || attrs.has("tabIndex") || attrs.has("contentEditable")) controls.push(row);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "createElement") {
      const first = node.arguments[0];
      if (first && ts.isStringLiteral(first) && native.has(first.text)) controls.push({...entry(),tag:first.text,imperative:true});
    }
    ts.forEachChild(node, next => visit(next,owner));
  }
  visit(source,path.basename(file).split(".")[0]);
}
files("src");
let area="";
for (const [i,text] of lines("docs/FEATURES.md").entries()) {
  if (text.startsWith("## ")) area=text.slice(3);
  if (/^\s*[-*] /.test(text)) features.push({id:"docs/FEATURES.md:"+(i+1),area,title:text.trim().slice(2)});
  else if (features.length && /^\s+\S/.test(text)) features.at(-1).title+=" "+text.trim();
}
const suite=json("suite");
const scenarios=suite.areas.flatMap(a=>a.scenarios.map(s=>({...s,area:a.id})));
const commands=json("command-contract").commands;
const regressions=json("regression-contract").regressions;
const owners=new Set(controls.map(c=>c.owner));
const shared=placements.filter(p=>owners.has(p.tag) || p.events.length || p.spread);
process.stdout.write(JSON.stringify({controls,placements:shared,features,scenarios,commands,regressions},null,2)+"\n");
