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
      title: "{ view, mount, createH } (core)",
      code: "export { view, mount, createH } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ when, match, each } (control)",
      code: "export { when, match, each } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity", "./utils"],
      externalSymbols: ["createH"],
    },
    {
      title: "{ listen, isView } (utils)",
      code: "export { listen, isView } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ trackFocus, trackSize, trackPointerDrag, trackDragOver }",
      code: "export { trackFocus, trackSize, trackPointerDrag, trackDragOver } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ svg }",
      code: "export { svg } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity", "./dom", "./listen"],
    },
  ],
});
