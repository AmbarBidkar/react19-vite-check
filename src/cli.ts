#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { parseArgs, styleText } from "node:util";
import { checkProject, type Report } from "./project.js";
import { RULE_IDS, RULES, type RuleId } from "./rules.js";

const HELP = `Finds code that still builds but breaks at runtime after moving to React 19 and Vite.

Usage: react19-vite-check [folder or file] [options]

  --only <rule>     Run only this rule. Can be repeated.
  --ignore <rule>   Skip this rule. Can be repeated.
  --all             Run library rules whatever versions are installed.
  --full            List every place, not only the first five per rule.
  --json            Print the report as JSON.
  --rules           List the rules.
  -v, --version     Print the version.
  -h, --help        Print this help.

Exit code: 0 when there are no errors, 1 when there are, 2 when the command is wrong.
To skip one line, put a comment on it or above it: // react19-vite-ignore rule-name
`;

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string) => styleText(style, text, { stream: process.stdout });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function fail(message: string): never {
  process.stderr.write(`${message}\nRun react19-vite-check --help for usage.\n`);
  process.exit(2);
}

function read() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { only: { type: "string", multiple: true }, ignore: { type: "string", multiple: true }, all: { type: "boolean" }, full: { type: "boolean" }, json: { type: "boolean" }, rules: { type: "boolean" }, version: { type: "boolean", short: "v" }, help: { type: "boolean", short: "h" } },
    });
  } catch (e) {
    return fail((e as Error).message);
  }
}

function print({ findings, files, unread, skipped }: Report, full: boolean) {
  const out: string[] = [];
  const order = RULE_IDS.map((id) => ({ id, rule: RULES[id], list: findings.filter((f) => f.rule === id) })).filter((x) => x.list.length);
  order.sort((a, b) => Number(a.rule.severity === "warning") - Number(b.rule.severity === "warning") || b.list.length - a.list.length);
  for (const { id, rule, list } of order) {
    const label = rule.severity === "error" ? paint(["bold", "red"], "error") : paint(["bold", "yellow"], "warning");
    out.push(`${label}  ${paint("bold", rule.title)}  ${paint("dim", id)}`, `  ${rule.why}`, `  ${paint("green", "Fix:")} ${rule.fix}`);
    const shown = full ? list : list.slice(0, 5);
    for (const f of shown) out.push(`    ${paint("cyan", `${f.file}:${f.line}:${f.column}`)}  ${f.message}`);
    if (list.length > shown.length) out.push(paint("dim", `    and ${list.length - shown.length} more. Use --full to list them.`));
    out.push("");
  }
  for (const u of unread) out.push(`${paint("yellow", "Could not read")} ${u.file}: ${u.error}`);
  for (const s of skipped) out.push(paint("dim", `Skipped ${s.group} rules: ${s.reason}. Use --all to run them.`));
  const errors = findings.filter((f) => RULES[f.rule].severity === "error").length;
  out.push(findings.length ? paint("bold", `${plural(errors, "error")} and ${plural(findings.length - errors, "warning")} in ${plural(files, "file")}.`) : paint(["bold", "green"], `No problems found in ${plural(files, "file")}.`));
  process.stdout.write(`${out.join("\n")}\n`);
}

const { values, positionals } = read();
if (values.help) process.stdout.write(HELP);
else if (values.version) process.stdout.write(`${(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version}\n`);
else if (values.rules) process.stdout.write(`${RULE_IDS.map((id) => `${id.padEnd(24)} ${RULES[id].severity.padEnd(8)} ${RULES[id].title}`).join("\n")}\n`);
else {
  if (positionals.length > 1) fail("Give one folder or file.");
  const target = positionals[0] ?? ".";
  if (!existsSync(target)) fail(`${target} does not exist.`);
  for (const id of [...(values.only ?? []), ...(values.ignore ?? [])]) if (!RULE_IDS.includes(id as RuleId)) fail(`There is no rule called ${id}. Use --rules to list them.`);
  const report = checkProject(target, { all: values.all, only: values.only as RuleId[], ignore: values.ignore as RuleId[] });
  if (values.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else print(report, !!values.full);
  // Set the code and let output finish, because process.exit can cut off a long report in a pipe.
  process.exitCode = report.findings.some((f) => RULES[f.rule].severity === "error") ? 1 : 0;
}
