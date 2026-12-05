/// <reference lib="dom" />
/** Templates are imported as plain strings (Vite's ?raw suffix). */
declare module '*.html?raw' {
  const source: string;
  export default source;
}
/** Stylesheets are imported for their side effect; Vite injects them. */
declare module '*.css';
