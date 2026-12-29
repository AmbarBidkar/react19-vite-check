import { describe, expect, test } from "vitest";
import { RULE_IDS } from "../src/rules.js";
import { checkSource } from "../src/source.js";

const rules = (code: string, file = "src/a.jsx") => {
  const r = checkSource(code, file);
  expect(r.error).toBeUndefined();
  return r.findings.map((f) => f.rule);
};

const BAD: [rule: string, code: string, file?: string][] = [
  ["process-env", "fetch(process.env.REACT_APP_API)"],
  ["process-env", "const { REACT_APP_API } = process.env"],
  ["process-env", "const x = process.env[name]"],
  ["process-env", "const x: string = process.env.REACT_APP_API!", "src/a.ts"],
  ["process-env", "process?.env?.REACT_APP_API"],
  ["commonjs", 'const x = require("./x.png")'],
  ["commonjs", 'require.context("./", true)'],
  ["commonjs", "module.exports = {}"],
  ["commonjs", "exports.a = 1"],
  ["node-global", "global.foo = 1"],
  ["jsx-in-js", "export default () => <b/>", "src/a.js"],
  ["jsx-in-js", "export default () => <></>", "src/a.js"],
  ["svg-component", 'import { ReactComponent as Logo } from "./logo.svg"'],
  ["function-default-props", "function A() {} A.defaultProps = { a: 1 }"],
  ["function-default-props", "const A = ({ a }) => a; A.defaultProps = {}"],
  ["function-default-props", "const A = React.memo(function A() {}); A.defaultProps = {}"],
  ["function-default-props", "const A = forwardRef((p, r) => null); A.defaultProps = {}"],
  ["function-default-props", "const A = memo(B); A.defaultProps = {}"],
  ["prop-types", "function A() {} A.propTypes = {}"],
  ["prop-types", "class A extends C { static propTypes = {} }"],
  ["removed-react-api", 'import ReactDOM from "react-dom"; ReactDOM.render(a, b)'],
  ["removed-react-api", 'import * as D from "react-dom"; D.findDOMNode(a)'],
  ["removed-react-api", 'import { unmountComponentAtNode as u } from "react-dom"'],
  ["removed-react-api", 'import { Simulate } from "react-dom/test-utils"'],
  ["removed-react-api", 'import React from "react"; React.createFactory("a")'],
  ["string-ref", 'const x = <input ref="name" />'],
  ["legacy-context", "class A extends C { static contextTypes = {} }"],
  ["legacy-context", "class A extends C {} A.childContextTypes = {}"],
  ["transition-node-ref", 'import { CSSTransition as T } from "react-transition-group"; const x = <T in timeout={1}><b/></T>'],
  ["bare-history", 'const go = () => history.push("/a")'],
  ["bare-history", "history.goBack()"],
  ["removed-router-api", 'import { useHistory } from "react-router-dom"'],
  ["removed-router-api", 'import { Route } from "react-router-dom"; const x = <Route path="/" component={A} />'],
  ["router-props", 'function A(props) { props.history.push("/") }'],
  ["router-props", 'class A extends C { go() { this.props.history.push("/") } }'],
  ["grid-value-params", "const c = { valueGetter: (params) => params.row.name }"],
  ["grid-value-params", "const c = { valueFormatter: ({ value }) => value + 1 }"],
  ["grid-value-params", "const c = { valueGetter(params) { return params.row.name } }"],
];
test.each(BAD)("%s: %s", (rule, code, file) => expect(rules(code, file)).toEqual([rule]));

const GOOD: [why: string, code: string, file?: string][] = [
  ["NODE_ENV is replaced by Vite", 'if (process.env.NODE_ENV === "production") a()'],
  ["import.meta.env is correct", "import.meta.env.VITE_API"],
  ["process is a local variable", "function f(process) { return process.env.X }"],
  ["guarded with typeof", 'const x = typeof process !== "undefined" ? process.env.X : ""'],
  ["guarded with typeof, using &&", 'const x = typeof process !== "undefined" && process.env.X'],
  ["config files run in Node", "module.exports = { a: process.env.X, b: require('c') }", "webpack.config.js"],
  ["tests run in Node", "global.fetch = process.env.X", "src/a.test.js"],
  ["scripts with a shebang run in Node", "#!/usr/bin/env node\nrequire('a')"],
  ["scripts that load Node modules", 'const fs = require("fs"); const p = process.env.X'],
  ["scripts that import Node modules", 'import path from "node:path"; global.x = process.env.X'],
  ["require is a local variable", "define((require) => { require('a') })"],
  ["JSX in .jsx", "export default () => <b/>"],
  ["SVG as a URL", 'import logo from "./logo.svg"'],
  ["SVG with svgr", 'import Logo from "./logo.svg?react"'],
  ["defaultProps on a class", "class A extends C {} A.defaultProps = {}"],
  ["static defaultProps on a class", "class A extends C { static defaultProps = {} }"],
  ["defaultProps on something imported", 'import A from "a"; A.defaultProps = {}'],
  ["react-dom APIs that still exist", 'import ReactDOM, { createPortal, flushSync } from "react-dom"; ReactDOM.createPortal(a, b)'],
  ["render from another library", 'import { render } from "@testing-library/react"; render(a)'],
  ["act still exists in test-utils", 'import { act } from "react-dom/test-utils"'],
  ["object ref", "const x = <input ref={r} />"],
  ["contextType is still supported", "class A extends C { static contextType = X }"],
  ["transition with nodeRef", 'import { CSSTransition } from "react-transition-group"; const x = <CSSTransition nodeRef={r}><b/></CSSTransition>'],
  ["transition with spread props", 'import { Transition } from "react-transition-group"; const x = <Transition {...p}><b/></Transition>'],
  ["another library's Transition", 'import { Transition } from "@headlessui/react"; const x = <Transition><b/></Transition>'],
  ["history from a hook", 'const history = useThing(); history.push("/")'],
  ["history from props", 'function A({ history }) { history.push("/") }'],
  ["history imported", 'import { history } from "./h"; history.push("/")'],
  ["real window.history methods", "history.pushState({}, '', '/'); history.back(); window.history.go(-1)"],
  ["Switch from another library", 'import { Switch } from "@mui/material"'],
  ["another library's Route", 'import { Route } from "wouter"; const x = <Route component={A} />'],
  ["element on Route", 'import { Route } from "react-router-dom"; const x = <Route path="/" element={<A />} />'],
  ["new grid arguments", "const c = { valueGetter: (value, row) => row.name }"],
  ["new grid with value only", "const c = { valueFormatter: (value) => value.toFixed(2) }"],
  ["type-only import", 'import type { useHistory } from "react-router-dom"', "src/a.ts"],
  ["text that only mentions the pattern", 'const help = "process.env.REACT_APP_X and history.push"; // global.foo'],
];
test.each(GOOD)("no finding: %s", (_, code, file) => expect(rules(code, file)).toEqual([]));

describe("ignore comments", () => {
  test("same line, line above, named, and in JSX", () => {
    expect(rules("history.push(1) // react19-vite-ignore")).toEqual([]);
    expect(rules("// react19-vite-ignore bare-history\nhistory.push(1)")).toEqual([]);
    expect(rules('const x = <p>\n{/* react19-vite-ignore string-ref */}\n<b ref="a"/></p>')).toEqual([]);
  });
  test("a different rule name does not hide it", () => expect(rules("// react19-vite-ignore process-env\nhistory.push(1)")).toEqual(["bare-history"]));
  test("a reason in plain words is allowed", () => expect(rules("history.push(1) // react19-vite-ignore patched elsewhere")).toEqual([]));
});
test("position is exact", () => expect(checkSource('const a = 1;\n  history.push("/")', "a.js").findings[0]).toMatchObject({ line: 2, column: 3, message: "history.push" }));
test("only the first JSX in a .js file is listed", () => expect(rules("const a = <b/>; const c = <i/>", "a.js")).toEqual(["jsx-in-js"]));
test("syntax: TypeScript generics, decorators and Flow", () => {
  expect(rules("const f = <T,>(x: T) => <b>{x as string}</b>;", "a.tsx")).toEqual([]);
  expect(rules("@dec class A { @x y!: string } const z = <any>a", "a.ts")).toEqual([]);
  expect(rules("// @flow\ntype P = {| a: string |}; const f = (p: P): number => 1", "a.jsx")).toEqual([]);
});
test("a broken file is reported, not thrown", () => expect(checkSource("const = {{{", "a.js").error).toBeTruthy());
test("every source rule has a test", () => {
  const elsewhere = ["html-placeholder", "incompatible-package", "plural-keys"];
  expect(RULE_IDS.filter((id) => !elsewhere.includes(id) && !BAD.some(([rule]) => rule === id))).toEqual([]);
});
