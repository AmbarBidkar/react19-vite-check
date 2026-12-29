import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { checkProject, major } from "../src/project.js";

const made: string[] = [];
function project(files: Record<string, string | object>) {
  const root = mkdtempSync(join(tmpdir(), "r19v-"));
  made.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return root;
}
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const list = (root: string, options = {}) => checkProject(root, options).findings.map((f) => `${f.file}:${f.line} ${f.rule}`);
const NEW = { dependencies: { react: "^19.0.0", "react-router-dom": "^6.30.0", i18next: "^25.0.0", "@mui/x-data-grid": "^8.0.0" } };

test("html, translations and packages", () => {
  const root = project({
    "package.json": { dependencies: { ...NEW.dependencies, "react-quill": "2" } },
    "public/index.html": '<html>\n<link href="%PUBLIC_URL%/a.ico">',
    "public/locales/en/t.json": { member: "member", member_plural: "members", deep: { a_plural: "x" } },
    "src/i18n/fr.json": { a_one: "a", a_other: "b" },
    "src/data.json": { a_plural: "not a translation" },
  });
  expect(list(root)).toEqual(["package.json:7 incompatible-package", "public/index.html:2 html-placeholder", "public/locales/en/t.json:3 plural-keys"]);
});
test("generated folders, hidden files and minified files are never opened", () => {
  const bad = "history.push(1)";
  const root = project({ "package.json": NEW, "node_modules/a/i.js": bad, "dist/i.js": bad, ".env.js": bad, ".git/i.js": bad, "public/x.js": bad, "src/a.min.js": bad, "src/a.d.ts": "declare const history: any;", "src/a.js": bad });
  expect(list(root)).toEqual(["src/a.js:1 bare-history"]);
});
test("library rules wait for the right version, and --all overrides that", () => {
  const files = { "package.json": { dependencies: { "react-router-dom": "5.3.4" } }, "src/a.js": 'history.push("/")' };
  const report = checkProject(project(files));
  expect(report.findings).toEqual([]);
  expect(report.skipped).toEqual([{ group: "router", reason: "react-router-dom 5 is installed, and these rules start at 6" }]);
  expect(list(project(files), { all: true })).toEqual(["src/a.js:1 bare-history"]);
});
test("Vite rules do not run on projects built with something else", () => {
  const files = (deps: object) => ({ "package.json": { dependencies: deps }, "src/a.ts": "export const k = process.env.NEXT_PUBLIC_K;" });
  expect(checkProject(project(files({ next: "15" })))).toMatchObject({ findings: [], skipped: [{ group: "vite", reason: "this project is built with next" }] });
  expect(list(project(files({ vite: "8" })))).toHaveLength(1);
  expect(list(project(files({ "react-scripts": "5" })))).toHaveLength(1);
});
test("workspaces use their own versions", () => {
  const code = 'history.push("/")';
  const root = project({ "package.json": {}, "old/package.json": { dependencies: { "react-router-dom": "5" } }, "old/src/a.js": code, "new/package.json": NEW, "new/src/a.js": code });
  expect(list(root)).toEqual(["new/src/a.js:1 bare-history"]);
});
test("i18next can be told to keep old plurals, until version 24", () => {
  const files = (v: string) => ({ "package.json": { dependencies: { i18next: v } }, "src/i18n/en.json": { a_plural: "x" }, "src/i18n/index.js": 'i18n.init({ compatibilityJSON: "v3" })' });
  expect(list(project(files("23.1.0")))).toEqual([]);
  expect(list(project(files("25.1.0")))).toEqual(["src/i18n/en.json:1 plural-keys"].map((x) => x.replace(":1 ", ":2 ")));
});
test("old svgr still exports ReactComponent", () => {
  const files = (v: string) => ({ "package.json": { devDependencies: { "vite-plugin-svgr": v } }, "src/a.jsx": 'import { ReactComponent as A } from "./a.svg"' });
  expect([list(project(files("^3.2.0"))).length, list(project(files("^4.2.0"))).length]).toEqual([0, 1]);
});
test("one file, only and ignore", () => {
  const root = project({ "package.json": NEW, "src/a.jsx": "history.push(process.env.REACT_APP_X)" });
  expect(list(join(root, "src/a.jsx"))).toHaveLength(2);
  expect(list(root, { only: ["process-env"] })).toEqual(["src/a.jsx:1 process-env"]);
  expect(list(root, { ignore: ["process-env"] })).toEqual(["src/a.jsx:1 bare-history"]);
});
test("version ranges", () => expect(["^6.4.0", ">=7", "latest", "workspace:*", undefined, "npm:x@5.1.0"].map(major)).toEqual([6, 7, null, null, null, 5]));

const CLI = join(process.cwd(), "dist/cli.js");
beforeAll(() => {
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, "run", "build", "--silent"]);
  else execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "build", "--silent"], { shell: process.platform === "win32" });
}, 30_000);
const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined } });

test("command: exit codes, output and JSON", () => {
  const bad = project({ "package.json": NEW, "src/a.jsx": Array.from({ length: 7 }, () => 'history.push("/")').join("\n") });
  const run = cli(bad);
  expect(run.status).toBe(1);
  expect(run.stdout).toContain("src/a.jsx:1:1  history.push");
  expect(run.stdout).toContain("and 2 more");
  expect(run.stdout).toContain("7 errors and 0 warnings in 2 files.");
  expect(cli(bad, "--full").stdout).not.toContain("more. Use");
  expect(JSON.parse(cli(bad, "--json").stdout).findings).toHaveLength(7);

  const warnings = cli(project({ "src/a.jsx": "function A() {} A.propTypes = {}" }));
  expect([warnings.status, warnings.stdout.includes("0 errors and 1 warning")]).toEqual([0, true]);
  expect(cli(project({ "src/a.jsx": "export {}" })).stdout).toContain("No problems found in 1 file.");
});
test("command: help, version, rules and mistakes", () => {
  expect(cli("--help").stdout).toContain("Usage:");
  const { version } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  expect(cli("--version").stdout).toBe(`${version}\n`);
  expect(cli("--rules").stdout.trim().split("\n")).toHaveLength(18);
  for (const args of [["--nope"], ["missing-folder"], [".", "."], ["--only", "nope"]]) expect(cli(...args).status, args.join(" ")).toBe(2);
});
