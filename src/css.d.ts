// Lets TypeScript accept `import "./chronos.css"`. The build puts the CSS in
// the extension's bundle and adds it to the page.
declare module "*.css" {}

// A file's text, as a string (Vite's `?raw`).
declare module "*?raw" {
  const text: string;
  export default text;
}
