# react19-vite-check

[![npm version](https://img.shields.io/npm/v/react19-vite-check.svg)](https://www.npmjs.com/package/react19-vite-check)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/AmbarBidkar/react19-vite-check/blob/main/LICENSE)
[![node](https://img.shields.io/badge/node-%5E22.18%20%7C%7C%20%3E%3D24.11-brightgreen.svg)](https://www.npmjs.com/package/react19-vite-check)

Finds code that still builds but breaks at runtime after moving to React 19 and Vite.

**[npm](https://www.npmjs.com/package/react19-vite-check)** · **[GitHub](https://github.com/AmbarBidkar/react19-vite-check)** · **[Report an Issue](https://github.com/AmbarBidkar/react19-vite-check/issues)**

Moving from Create React App, or upgrading to React 19, leaves behind patterns that lint and build often accept. They fail later, when someone clicks a button or an empty cell appears. This tool looks for those patterns and explains each one.

```bash
npx react19-vite-check
```

```text
error  defaultProps on a function component  function-default-props
  React 19 ignores it in JSX without a warning, so the props are undefined. Class components still support it.
  Fix: Use default values in the parameters. Keep array and object defaults in a constant outside the component, so they do not change on every render.
    src/components/Modal.jsx:64:1  Modal.defaultProps
```

It only reads files and never changes them. Nothing is sent anywhere. Hidden files, including `.env`, are never opened.

## What it finds

| Rule | Problem |
|---|---|
| `process-env` | `process.env.X` in browser code |
| `commonjs` | `require`, `require.context` and `module.exports` in source files |
| `node-global` | `global.x` in browser code |
| `jsx-in-js` | JSX in a `.js` file |
| `svg-component` | `ReactComponent` imported from an SVG |
| `html-placeholder` | `%PUBLIC_URL%` and `%REACT_APP_X%` in `index.html` |
| `function-default-props` | `defaultProps` on function, `memo` and `forwardRef` components |
| `prop-types` | `propTypes`, which are no longer checked (warning) |
| `removed-react-api` | `ReactDOM.render`, `findDOMNode`, `createFactory` and others |
| `string-ref` | `ref="name"` |
| `legacy-context` | `contextTypes` and `childContextTypes` |
| `transition-node-ref` | `CSSTransition` or `Transition` without `nodeRef` |
| `incompatible-package` | Packages that do not work with React 19 |
| `bare-history` | `history.push()` where `history` is really `window.history` |
| `removed-router-api` | `useHistory`, `Switch`, `<Route component>` and others |
| `router-props` | `props.history.push()` |
| `grid-value-params` | Old `valueGetter` and `valueFormatter` arguments in MUI X Data Grid |
| `plural-keys` | i18next translation keys ending in `_plural` |

React Router rules run from version 6, MUI X from 7 and i18next from 21, based on the nearest `package.json`. Vite rules are skipped in projects built with another tool, such as Next.js. Use `--all` to run everything, for example before you upgrade.

## Options

```text
--only <rule>     Run only this rule. Can be repeated.
--ignore <rule>   Skip this rule. Can be repeated.
--all             Run library rules whatever versions are installed.
--full            List every place, not only the first five per rule.
--json            Print the report as JSON.
--rules           List the rules.
```

The exit code is 1 when there are errors, so it can fail a CI job. Warnings alone exit with 0.

To skip one line, put a comment on it or above it:

```js
// react19-vite-ignore bare-history
history.push("/legacy");
```

## Use it from code

```js
import { checkProject, checkSource } from "react19-vite-check";

const { findings } = checkProject("./my-app");
const { findings: one } = checkSource('history.push("/")', "a.jsx");
```

## Limits

- It checks one file at a time. `defaultProps` set on a component imported from another file is not reported, because it could be a class.
- `grid-value-params` relies on common parameter names, such as `params`.
- It finds known patterns. A clean report does not prove that a migration is complete.

## Links

- **npm Package:** https://www.npmjs.com/package/react19-vite-check
- **Source Code:** https://github.com/AmbarBidkar/react19-vite-check
- **Issues:** https://github.com/AmbarBidkar/react19-vite-check/issues
- **Portfolio:** https://ambar-bidkar.vercel.app

## License

Needs Node.js 22.18 or later in the 22 line, or 24.11 and later. MIT licensed.
