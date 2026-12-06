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
      title: "{ dom, mount, listen, isView }",
      code: "export { dom, mount, listen, isView } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ dom }",
      code: "export { dom } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ mount }",
      code: "export { mount } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
    {
      title: "{ listen }",
      code: "export { listen } from './src'",
      externals: ["@embra/disposable", "@embra/reactivity"],
    },
  ],
});
