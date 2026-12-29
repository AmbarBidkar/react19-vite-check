export type Severity = "error" | "warning";

/** Library rules only run when that library is installed at a version they apply to. */
export type Group = "react" | "vite" | "router" | "mui-x" | "i18next";

export interface Rule {
  group: Group;
  severity: Severity;
  title: string;
  /** What happens if nothing is changed. */
  why: string;
  fix: string;
}

export const RULES = {
  "process-env": {
    group: "vite", severity: "error", title: "process.env does not exist in the browser",
    why: "It throws in the dev server. In a production build it can silently become undefined.",
    fix: "Use import.meta.env.VITE_NAME, and rename the variable in your env files. process.env.NODE_ENV still works.",
  },
  "commonjs": {
    group: "vite", severity: "error", title: "require and module.exports in source files",
    why: "The dev server sends source files to the browser as native modules, where neither exists.",
    fix: "Use import and export. For require.context, use import.meta.glob.",
  },
  "node-global": {
    group: "vite", severity: "error", title: "global does not exist in the browser",
    why: "webpack added it. Vite does not, so it throws a ReferenceError.",
    fix: "Use globalThis.",
  },
  "jsx-in-js": {
    group: "vite", severity: "error", title: "JSX in a .js file",
    why: "Vite does not parse JSX in .js files, so the build fails.",
    fix: "Rename the file to .jsx.",
  },
  "svg-component": {
    group: "vite", severity: "error", title: "ReactComponent imported from an SVG",
    why: "This export came from Create React App. In Vite the build fails.",
    fix: 'Add vite-plugin-svgr and write: import Logo from "./logo.svg?react".',
  },
  "html-placeholder": {
    group: "vite", severity: "error", title: "Create React App placeholder in index.html",
    why: "Vite leaves it in the page as plain text, so the link is broken.",
    fix: "Replace %PUBLIC_URL%/file with /file, and %REACT_APP_NAME% with %VITE_NAME%.",
  },
  "function-default-props": {
    group: "react", severity: "error", title: "defaultProps on a function component",
    why: "React 19 ignores it in JSX without a warning, so the props are undefined. Class components still support it.",
    fix: "Use default values in the parameters. Keep array and object defaults in a constant outside the component, so they do not change on every render.",
  },
  "prop-types": {
    group: "react", severity: "warning", title: "propTypes are no longer checked",
    why: "React 19 ignores them without a warning. Nothing breaks, but nothing is checked either.",
    fix: "Use TypeScript, or remove them.",
  },
  "removed-react-api": {
    group: "react", severity: "error", title: "API removed in React 19",
    why: "The import fails or the call throws.",
    fix: "Use createRoot and hydrateRoot from react-dom/client, refs in place of findDOMNode, act from react, and JSX in place of createFactory.",
  },
  "string-ref": {
    group: "react", severity: "error", title: "String ref",
    why: "React 19 removed string refs, so this.refs stays empty.",
    fix: "Use useRef, createRef or a callback ref.",
  },
  "legacy-context": {
    group: "react", severity: "error", title: "Legacy context",
    why: "React 19 removed contextTypes and childContextTypes, so this.context is empty.",
    fix: "Use createContext, with static contextType or useContext.",
  },
  "transition-node-ref": {
    group: "react", severity: "error", title: "Transition without nodeRef",
    why: "react-transition-group falls back to findDOMNode, which React 19 removed, so it throws when the transition starts.",
    fix: "Create a ref, pass it as nodeRef, and attach it to the child element.",
  },
  "incompatible-package": {
    group: "react", severity: "error", title: "Package that does not work with React 19",
    why: "It relies on something React 19 removed.",
    fix: "Replace it.",
  },
  "bare-history": {
    group: "router", severity: "error", title: "history is the browser's own object here",
    why: "Nothing in this file defines history, so it means window.history, which has no such method. Lint and build both pass, and it throws on click.",
    fix: "Use const navigate = useNavigate(), then navigate(path) or navigate(-1).",
  },
  "removed-router-api": {
    group: "router", severity: "error", title: "API removed in React Router 6",
    why: "The import fails, or the prop is ignored and the route shows nothing.",
    fix: "useHistory → useNavigate, Switch → Routes, Redirect → <Navigate>, useRouteMatch → useMatch, <Route component={X}> → <Route element={<X />}>.",
  },
  "router-props": {
    group: "router", severity: "error", title: "history taken from route props",
    why: "React Router 6 does not pass history to route components, so it is undefined.",
    fix: "Use useNavigate in the component.",
  },
  "grid-value-params": {
    group: "mui-x", severity: "error", title: "Old Data Grid callback arguments",
    why: "Since version 7, valueGetter and valueFormatter receive (value, row), not params. The old form shows empty cells or throws.",
    fix: "Change (params) => params.row.name to (value, row) => row.name.",
  },
  "plural-keys": {
    group: "i18next", severity: "error", title: "Translation keys ending in _plural",
    why: "i18next 21 and later never read them, so counts show the singular text, like \"5 member\".",
    fix: "Rename key to key_one and key_plural to key_other. Some languages need more forms.",
  },
} as const satisfies Record<string, Rule>;

export type RuleId = keyof typeof RULES;
export const RULE_IDS = Object.keys(RULES) as RuleId[];

export const INCOMPATIBLE: Record<string, string> = {
  "react-quill": "Calls findDOMNode. Try react-quill-new.",
  "@material-ui/core": "Calls findDOMNode. Move to @mui/material.",
  enzyme: "Has no adapter for React 19. Use @testing-library/react.",
  "react-hot-loader": "Not needed. Vite has its own fast refresh.",
  "@testing-library/react-hooks": "Does not support React 18 or later. Use renderHook from @testing-library/react.",
};
