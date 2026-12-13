import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pruneBranchesPlugin } from "@embra/esbuild-plugin-prune-branches";
import { build as buildDts } from "@hyrious/dts";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const outdir = join(root, "dist");
const entryPoints = {
  index: join(root, "src/index.ts"),
};
const { name: packageName } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const cachePath = join(root, "mangle-cache.json");
const mangleCache: Record<string, string | false> = JSON.parse(await readFile(cachePath, "utf8"));
const minify = Boolean(process.env.MINIFY);

await rm(outdir, { recursive: true, force: true });

for (const [extension, isDev] of [
  [".mjs", false],
  [".dev.mjs", true],
] as const) {
  const result = await build({
    absWorkingDir: root,
    entryPoints,
    outdir,
    outExtension: { ".js": extension },
    bundle: true,
    format: "esm",
    platform: "neutral",
    packages: "external",
    external: [packageName],
    target: "esnext",
    treeShaking: true,
    define: { __DEV__: String(isDev) },
    minify: !isDev && minify,
    mangleProps: /[^_]_$/,
    mangleQuoted: true,
    mangleCache,
    plugins: [pruneBranchesPlugin({ __DEV__: isDev })],
    logLevel: "info",
  });

  Object.assign(mangleCache, result.mangleCache);
}

await buildDts({
  entryPoints,
  outdir,
  exclude: [packageName],
  outputOptions: {
    entryFileNames: "[name].d.mts",
  },
});

const prodBundle = await readFile(join(outdir, "index.mjs"), "utf8");
const devBundle = await readFile(join(outdir, "index.dev.mjs"), "utf8");
assert(!/process\.env|__DEV__/.test(prodBundle), "Dev token leaked into index.mjs");
assert(!/process\.env|__DEV__/.test(devBundle), "Unresolved env token leaked into index.dev.mjs");
if (!minify) {
  assert(!/\bdev_/.test(prodBundle), "Dev identifier leaked into index.mjs");
}

const tier0 = await build({
  absWorkingDir: root,
  stdin: {
    contents: `export {
      el,
      svg,
      bindText,
      bindProp,
      bindAttr,
      bindStyle,
      bindClass,
      bindClassToggle,
      bindValue,
      bindChecked,
      listen,
      trackFocus,
      trackSize,
      trackPointerDrag,
      trackDragOver,
      isView,
    } from "./dist/index.mjs";`,
    resolveDir: root,
    loader: "js",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  target: "esnext",
  treeShaking: true,
  plugins: [
    {
      name: "pure-peer-externals",
      setup(b) {
        b.onResolve({ filter: /^@embra\// }, (args) => ({
          path: args.path,
          external: true,
          sideEffects: false,
        }));
      },
    },
  ],
});
const tier0Code = tier0.outputFiles[0].text;
assert(!/@embra\/disposable|@embra\/reactivity/.test(tier0Code), "Tier 0 exports pulled peer runtime dependencies");

await writeFile(cachePath, `${JSON.stringify(mangleCache, null, 2)}\n`);
