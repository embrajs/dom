import { pruneBranchesPlugin } from "@embra/esbuild-plugin-prune-branches";
import { defineConfig } from "export-size-svg";

import mangleCache from "./mangle-cache.json" with { type: "json" };

export default defineConfig({
  title: "@embra/dom",
  out: "./docs/assets",
  esbuildOptions: {
    sourcesContent: false,
    define: {
      __DEV__: "false",
    },
    mangleProps: /[^_]_$/,
    mangleQuoted: true,
    mangleCache,
    plugins: [pruneBranchesPlugin({ __DEV__: false })],
  },
  svg: {
    cardWidth: 400,
    theme: {
      titleColor: "#fb4c1bf7",
      progressColor: "#fb4a1b",
      progressTrackColor: "#fb4c1b37",
    },
  },
  exports: [
    {
      title: "{ el, svg } (elements)",
      code: "export { el, svg } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ bindText, bindProp, bindAttr, ... } (bindings)",
      code: "export { bindText, bindProp, bindAttr, bindStyle, bindClassToggle, bindValue, bindChecked } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity", "./shared"],
    },
    {
      title: "{ view, viewScope, cls, mount, when, match, each, ... } (views)",
      code: "export { view, viewScope, cls, mount, when, match, each, isView } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ listen, trackFocus, trackSize, ... } (events)",
      code: "export { listen, trackFocus, trackSize, trackPointerDrag, trackDragOver } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
  ],
});
