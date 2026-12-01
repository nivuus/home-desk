// Stylesheets are imported for their side effect only (`index.ts`): rollup-plugin-import-css
// joins them into the bundle. TypeScript 6 checks side-effect imports by default
// (`noUncheckedSideEffectImports`), so it needs to know that a `.css` import resolves to a module.
declare module '*.css';
