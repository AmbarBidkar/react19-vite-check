import { parse, type ParserPlugin } from "@babel/parser";
import traverse, { type NodePath, type Scope } from "@babel/traverse";
import type * as t from "@babel/types";
import type { RuleId } from "./rules.js";

export interface Finding {
  rule: RuleId;
  file: string;
  line: number;
  column: number;
  message: string;
}

export interface SourceResult {
  findings: Finding[];
  /** Set when the file could not be read as JavaScript or TypeScript. */
  error?: string;
  /** i18next is told to keep reading the old plural keys. */
  oldPlurals?: boolean;
}

const REMOVED_DOM = new Set(["render", "hydrate", "unmountComponentAtNode", "findDOMNode", "unstable_renderSubtreeIntoContainer"]);
const REMOVED_SERVER = new Set(["renderToNodeStream", "renderToStaticNodeStream"]);
const REMOVED_ROUTER = new Set(["useHistory", "Switch", "Redirect", "withRouter", "useRouteMatch", "Prompt"]);
const HISTORY_METHODS = new Set(["push", "replace", "goBack", "goForward", "block", "listen", "createHref"]);
const ROUTE_PROPS = new Set(["component", "render"]);
const ROUTER = /^react-router(-dom)?$/;

/** Files that run in Node, where process, require and global are fine. */
export const isNodeFile = (file: string) =>
  /\.(cjs|cts)$|\.config\.\w+$|(^|\/)(setupProxy|setupTests|craco\.\w+|\.\w+rc)\.\w+$|\.(test|spec|stories)\.\w+$|(^|\/)(__tests__|__mocks__|cypress|e2e|scripts|server|config)\//.test(file);

/** A file that loads one of Node's own modules is a script, wherever it is kept. */
const NODE_IMPORT = /(?:\brequire\(\s*|\bfrom\s*|\bimport\s*)["'](?:node:[\w/]+|fs|fs\/promises|path|child_process|os|readline|http|https|worker_threads)["']/;

const IGNORE = /react19-vite-ignore(?:\s+([\w-]+(?:[\s,]+[\w-]+)*))?/;

function ignored(lines: string[], line: number, rule: RuleId) {
  return [lines[line - 1], lines[line - 2]].some((text) => {
    const m = text?.match(IGNORE);
    return m && (!m[1] || m[1].split(/[\s,]+/).includes(rule) || !/^[a-z]+-[a-z-]+/.test(m[1]));
  });
}

const keyName = (node: t.Node | null | undefined): string | null =>
  node?.type === "Identifier" || node?.type === "JSXIdentifier" ? node.name : node?.type === "StringLiteral" ? node.value : null;
const propertyOf = (node: t.MemberExpression | t.OptionalMemberExpression) => (node.computed && node.property.type === "Identifier" ? null : keyName(node.property));

/** The module and export a name was imported from, such as ["react-dom", "render"]. */
function importOf(scope: Scope, name: string): [source: string, imported: string] | null {
  const path = scope.getBinding(name)?.path;
  if (!path?.parentPath?.isImportDeclaration()) return null;
  const source = path.parentPath.node.source.value;
  if (path.isImportSpecifier()) return [source, keyName(path.node.imported)!];
  return [source, path.isImportDefaultSpecifier() ? "default" : "*"];
}

/** True for a function, an arrow function, or either wrapped in memo or forwardRef. */
function isFunctionComponent(node: t.Node | null | undefined): boolean {
  if (!node) return false;
  if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") return true;
  if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression") return isFunctionComponent(node.expression);
  if (node.type !== "CallExpression") return false;
  const callee = node.callee.type === "MemberExpression" ? propertyOf(node.callee) : keyName(node.callee);
  if (callee === "forwardRef") return true;
  return callee === "memo" && (node.arguments[0]?.type === "Identifier" || isFunctionComponent(node.arguments[0]));
}

function componentKind(scope: Scope, name: string): "function" | "class" | null {
  const path = scope.getBinding(name)?.path;
  if (!path) return null;
  if (path.isClassDeclaration()) return "class";
  if (path.isFunctionDeclaration()) return "function";
  if (path.isVariableDeclarator()) return path.node.init?.type === "ClassExpression" ? "class" : isFunctionComponent(path.node.init) ? "function" : null;
  return null;
}

const plugins = (file: string): ParserPlugin[] => (/\.[cm]?ts$/.test(file) ? ["typescript", "decorators"] : /\.tsx$/.test(file) ? ["typescript", "jsx", "decorators"] : ["jsx", "flow", "decorators"]);

export function checkSource(code: string, file: string): SourceResult {
  let ast: t.File;
  try {
    ast = parse(code, { sourceType: "unambiguous", allowReturnOutsideFunction: true, errorRecovery: true, plugins: plugins(file) }) as t.File;
  } catch (e) {
    return { findings: [], error: (e as Error).message };
  }

  const lines = code.split("\n");
  const node = isNodeFile(file) || code.startsWith("#!") || NODE_IMPORT.test(code);
  const findings: Finding[] = [];
  let jsxSeen = false;
  let oldPlurals = false;
  const add = (rule: RuleId, at: t.Node, message: string) => {
    const { line, column } = at.loc!.start;
    if (!ignored(lines, line, rule)) findings.push({ rule, file, line, column: column + 1, message });
  };

  /** Code such as `typeof process !== "undefined" && process.env.X` is already safe. */
  const guarded = (path: NodePath, name: string) =>
    !!path.findParent((p) => {
      const test = p.isLogicalExpression() ? p.node.left : p.isIfStatement() || p.isConditionalExpression() ? p.node.test : null;
      return !!test && new RegExp(`typeof\\s+${name}\\b`).test(code.slice(test.start!, test.end!));
    });
  const isGlobal = (path: NodePath, name: string) => !path.scope.hasBinding(name, { noGlobals: true });

  const jsx = (path: NodePath) => {
    if (jsxSeen || !/\.js$/.test(file)) return;
    jsxSeen = true;
    add("jsx-in-js", path.node, `Rename to ${file.split("/").pop()!.replace(/\.js$/, ".jsx")}`);
  };

  const member = (path: NodePath<t.MemberExpression> | NodePath<t.OptionalMemberExpression>) => {
    const { object } = path.node;
    const property = propertyOf(path.node);
    if (object.type === "Identifier") {
      const { name } = object;
      if (name === "process" && property === "env" && !node && isGlobal(path, "process") && !guarded(path, "process")) {
        const parent = path.parentPath;
        const key = parent?.isMemberExpression() || parent?.isOptionalMemberExpression() ? propertyOf(parent.node) : null;
        if (key !== "NODE_ENV") add("process-env", path.node, key ? `process.env.${key}` : "process.env");
      }
      if (name === "global" && !node && isGlobal(path, "global") && !guarded(path, "global")) add("node-global", object, `global.${property ?? "…"}`);
      if (name === "require" && property === "context" && !node && isGlobal(path, "require")) add("commonjs", path.node, "require.context(…)");
      if (name === "history" && property && HISTORY_METHODS.has(property) && isGlobal(path, "history")) add("bare-history", path.node, `history.${property}`);
      const from = importOf(path.scope, name);
      if (from && from[1] !== "render" && property) {
        const whole = from[1] === "default" || from[1] === "*";
        if (whole && from[0] === "react-dom" && REMOVED_DOM.has(property)) add("removed-react-api", path.node, `${name}.${property}`);
        if (whole && from[0] === "react-dom/server" && REMOVED_SERVER.has(property)) add("removed-react-api", path.node, `${name}.${property}`);
        if (whole && from[0] === "react" && property === "createFactory") add("removed-react-api", path.node, `${name}.createFactory`);
      }
    }
    // props.history.push(…) and this.props.history.push(…)
    if (property && ["push", "replace", "goBack", "goForward"].includes(property) && (object.type === "MemberExpression" || object.type === "OptionalMemberExpression") && propertyOf(object) === "history") {
      const owner = object.object;
      const props = owner.type === "Identifier" ? owner.name === "props" : owner.type === "MemberExpression" && owner.object.type === "ThisExpression" && propertyOf(owner) === "props";
      if (props) add("router-props", path.node, `props.history.${property}`);
    }
  };

  traverse(ast, {
    MemberExpression: member,
    OptionalMemberExpression: member,

    CallExpression(path) {
      const { callee, arguments: args } = path.node;
      if (!node && callee.type === "Identifier" && callee.name === "require" && isGlobal(path, "require") && !guarded(path, "require")) {
        add("commonjs", path.node, args[0]?.type === "StringLiteral" ? `require("${args[0].value}")` : "require(…)");
      }
    },

    AssignmentExpression(path) {
      const { left } = path.node;
      if (left.type !== "MemberExpression" || left.object.type !== "Identifier") return;
      const owner = left.object.name;
      const property = propertyOf(left);
      if (!node && isGlobal(path, owner) && ((owner === "module" && property === "exports") || owner === "exports")) return add("commonjs", left, owner === "exports" ? `exports.${property}` : "module.exports");
      const kind = componentKind(path.scope, owner);
      if (property === "defaultProps" && kind === "function") add("function-default-props", left, `${owner}.defaultProps`);
      if (property === "propTypes" && kind) add("prop-types", left, `${owner}.propTypes`);
      if ((property === "contextTypes" || property === "childContextTypes") && kind) add("legacy-context", left, `${owner}.${property}`);
    },

    ClassProperty(path) {
      if (!path.node.static || !path.findParent((p) => p.isClass())) return;
      const name = keyName(path.node.key);
      if (name === "contextTypes" || name === "childContextTypes") add("legacy-context", path.node, `static ${name}`);
      if (name === "propTypes") add("prop-types", path.node, "static propTypes");
    },

    ImportDeclaration(path) {
      if (path.node.importKind === "type") return;
      const source = path.node.source.value;
      if (source === "react-test-renderer/shallow") add("removed-react-api", path.node, source);
      for (const s of path.node.specifiers) {
        if (s.type !== "ImportSpecifier" || s.importKind === "type") continue;
        const name = keyName(s.imported)!;
        const removed = (source === "react-dom" && REMOVED_DOM.has(name)) || (source === "react-dom/server" && REMOVED_SERVER.has(name)) || (source === "react" && name === "createFactory") || (source === "react-dom/test-utils" && name !== "act");
        if (removed) add("removed-react-api", s, `${name} from ${source}`);
        if (ROUTER.test(source) && REMOVED_ROUTER.has(name)) add("removed-router-api", s, name);
        if (/\.svg$/.test(source) && name === "ReactComponent") add("svg-component", s, source);
      }
    },

    JSXElement: jsx,
    JSXFragment: jsx,

    JSXOpeningElement(path) {
      const { name, attributes } = path.node;
      const named = (n: string) => attributes.find((a) => a.type === "JSXAttribute" && keyName(a.name) === n) as t.JSXAttribute | undefined;
      const ref = named("ref");
      if (ref?.value?.type === "StringLiteral") add("string-ref", ref, `ref="${ref.value.value}"`);
      const from = name.type === "JSXIdentifier" ? importOf(path.scope, name.name) : null;
      if (from?.[0] === "react-transition-group" && ["CSSTransition", "Transition"].includes(from[1]) && !named("nodeRef") && !attributes.some((a) => a.type === "JSXSpreadAttribute")) {
        add("transition-node-ref", path.node, `<${from[1]}>`);
      }
      if (from && ROUTER.test(from[0]) && from[1] === "Route") {
        for (const a of attributes) if (a.type === "JSXAttribute" && ROUTE_PROPS.has(keyName(a.name) ?? "")) add("removed-router-api", a, `<Route ${keyName(a.name)}>`);
      }
    },

    "ObjectProperty|ObjectMethod"(path: NodePath) {
      const n = path.node as t.ObjectProperty | t.ObjectMethod;
      const name = keyName(n.key);
      if (name === "compatibilityJSON" && n.type === "ObjectProperty" && keyName(n.value) === "v3") oldPlurals = true;
      if (name !== "valueGetter" && name !== "valueFormatter") return;
      const fn = n.type === "ObjectMethod" ? n : n.value.type === "ArrowFunctionExpression" || n.value.type === "FunctionExpression" ? n.value : null;
      const first = fn?.params[0];
      if (!fn || fn.params.length !== 1 || !first) return;
      // Look for params.row and similar, so a function that already takes the value is left alone.
      const old = ["row", "value", "field", "id", "api", "getValue"];
      const body = code.slice(fn.body.start!, fn.body.end!);
      const uses = first.type === "Identifier" ? new RegExp(`(?<![\\w$.])${first.name.replace(/\$/g, "\\$")}\\??\\.(${old.join("|")})\\b`).test(body) && /^(params?|p|cell|data|row)$/i.test(first.name) : first.type === "ObjectPattern" && first.properties.some((p) => p.type === "ObjectProperty" && ["row", "value"].includes(keyName(p.key) ?? ""));
      if (uses) add("grid-value-params", n, name);
    },
  });
  return { findings, oldPlurals };
}
