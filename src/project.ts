import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { INCOMPATIBLE, RULES, type Group, type RuleId } from "./rules.js";
import { checkSource, type Finding } from "./source.js";

export interface Options {
  /** Run every rule, whatever versions are installed. */
  all?: boolean;
  only?: RuleId[];
  ignore?: RuleId[];
}

export interface Report {
  findings: Finding[];
  files: number;
  /** Files that could not be parsed. */
  unread: { file: string; error: string }[];
  /** Rule groups that did not run, and why. */
  skipped: { group: Group; reason: string }[];
}

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", "coverage", "public", "vendor", "storybook-static"]);
const SOURCE = /\.[cm]?[jt]sx?$/;
const LOCALE = /(^|\/)(locales?|i18n|translations?|langs?|languages)\//i;
const MAX_BYTES = 1_500_000;

type Dependencies = Record<string, string>;

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    // Hidden names are never opened, which covers .env files.
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path);
      // Translations are often kept in public/locales.
      else if (entry.name === "public") for (const p of walkPublic(path)) yield p;
    } else if (entry.isFile()) yield path;
  }
}

function* walkPublic(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walkPublic(path);
    else if (entry.isFile() && /\.(json|html)$/.test(entry.name)) yield path;
  }
}

function readDependencies(file: string): Dependencies {
  try {
    const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, Dependencies | undefined>;
    return { ...json.peerDependencies, ...json.devDependencies, ...json.dependencies };
  } catch {
    return {};
  }
}

/** "^6.4.0" → 6. Returns null for ranges with no number, such as "latest" or "workspace:*". */
export const major = (range: string | undefined) => {
  const m = range?.match(/\d+/);
  return m ? Number(m[0]) : null;
};

/** Why a group does not apply, or null when it does. An unreadable version counts as new. */
function skipReason(group: Group, deps: Dependencies): string | null {
  const need = (names: string[], from: number, label: string) => {
    const name = names.find((n) => deps[n]);
    if (!name) return `${label} is not installed`;
    const version = major(deps[name]);
    return version !== null && version < from ? `${name} ${version} is installed, and these rules start at ${from}` : null;
  };
  switch (group) {
    case "router": return need(["react-router-dom", "react-router"], 6, "React Router");
    case "mui-x": return need(["@mui/x-data-grid", "@mui/x-data-grid-pro", "@mui/x-data-grid-premium"], 7, "MUI X Data Grid");
    case "i18next": return need(["i18next"], 21, "i18next");
    // These tools provide process.env and accept JSX in .js files.
    case "vite": {
      const other = ["next", "gatsby", "expo", "react-native", "@remix-run/dev"].find((n) => deps[n]);
      return other && !deps.vite ? `this project is built with ${other}` : null;
    }
    default: return null;
  }
}

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

function checkHtml(text: string, file: string): Finding[] {
  return [...text.matchAll(/%(PUBLIC_URL|REACT_APP_\w+)%/g)].map((m) => ({ rule: "html-placeholder", file, line: lineAt(text, m.index), column: m.index - text.lastIndexOf("\n", m.index - 1), message: m[0] }));
}

function checkLocale(text: string, file: string): Finding[] {
  const keys = [...text.matchAll(/"((?:[^"\\]|\\.)+_plural)"\s*:/g)];
  if (!keys.length) return [];
  return [{ rule: "plural-keys", file, line: lineAt(text, keys[0]!.index), column: 1, message: keys.length === 1 ? keys[0]![1]! : `${keys[0]![1]} and ${keys.length - 1} more` }];
}

function checkPackage(text: string, file: string): Finding[] {
  let deps: Dependencies = {};
  try {
    const json = JSON.parse(text) as { dependencies?: Dependencies; devDependencies?: Dependencies };
    deps = { ...json.devDependencies, ...json.dependencies };
  } catch {
    return [];
  }
  return Object.entries(INCOMPATIBLE).filter(([name]) => name in deps).map(([name, advice]) => ({ rule: "incompatible-package", file, line: lineAt(text, text.indexOf(`"${name}"`)), column: 1, message: `${name}: ${advice}` }));
}

export function checkProject(target: string, options: Options = {}): Report {
  const start = resolve(target);
  const single = statSync(start).isFile();
  const root = single ? dirname(start) : start;
  const files = single ? [start] : [...walk(root)];
  const report: Report = { findings: [], files: 0, unread: [], skipped: [] };
  const skipped = new Map<Group, string>();
  const applied = new Set<Group>();
  let oldPlurals = false;

  // Each file follows the nearest package.json, so workspaces with different versions work.
  const cache = new Map<string, Dependencies>();
  const dependenciesFor = (dir: string): Dependencies => {
    const known = cache.get(dir);
    if (known) return known;
    const file = join(dir, "package.json");
    const parent = dirname(dir);
    const found = existsSync(file) ? readDependencies(file) : parent === dir ? {} : dependenciesFor(parent);
    cache.set(dir, found);
    return found;
  };

  for (const path of files) {
    const file = relative(root, path).split(sep).join("/");
    const name = file.split("/").pop()!;
    const kind = SOURCE.test(name) && !/\.min\.\w+$|\.d\.[cm]?ts$/.test(name) ? "source" : name === "index.html" ? "html" : name === "package.json" ? "package" : name.endsWith(".json") && LOCALE.test(`/${file}`) ? "locale" : null;
    if (!kind || statSync(path).size > MAX_BYTES) continue;
    const text = readFileSync(path, "utf8");
    report.files++;

    let found: Finding[];
    if (kind === "source") {
      const result = checkSource(text, file);
      if (result.error) report.unread.push({ file, error: result.error });
      oldPlurals ||= !!result.oldPlurals;
      found = result.findings;
    } else found = (kind === "html" ? checkHtml : kind === "package" ? checkPackage : checkLocale)(text, file);

    const deps = dependenciesFor(dirname(path));
    for (const f of found) {
      const { group } = RULES[f.rule];
      if (options.only?.length && !options.only.includes(f.rule)) continue;
      if (options.ignore?.includes(f.rule)) continue;
      const reason = options.all ? null : skipReason(group, deps);
      if (reason) skipped.set(group, reason);
      else {
        applied.add(group);
        // vite-plugin-svgr before version 4 still provided this export.
        const svgr = major(deps["vite-plugin-svgr"]);
        if (f.rule === "svg-component" && svgr !== null && svgr < 4) continue;
        report.findings.push(f);
      }
    }
  }
  if (oldPlurals && !options.all) {
    // Support for the old format ended in i18next 24.
    const version = major(dependenciesFor(root).i18next);
    if (version !== null && version < 24 && report.findings.some((f) => f.rule === "plural-keys")) {
      report.findings = report.findings.filter((f) => f.rule !== "plural-keys");
      skipped.set("i18next", 'compatibilityJSON: "v3" keeps the old plural keys working');
      applied.delete("i18next");
    }
  }
  report.skipped = [...skipped].filter(([group]) => !applied.has(group)).map(([group, reason]) => ({ group, reason }));
  return report;
}
