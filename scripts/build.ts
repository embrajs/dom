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

const entryHeader = (await readFile(entryPoints.index, "utf8")).match(/^\/\*\*[\s\S]*?\*\//)?.[0];
assert(entryHeader, "Package guide comment missing from src/index.ts");

await buildDts({
  entryPoints,
  outdir,
  exclude: [packageName],
  outputOptions: {
    entryFileNames: "[name].d.mts",
    banner: `${entryHeader}\n\n`,
  },
});

const dtsBundle = await readFile(join(outdir, "index.d.mts"), "utf8");
assert(dtsBundle.includes("llms.txt"), "Package guide missing from index.d.mts");
assert(
  dtsBundle.includes('declare const dynamicRoot: EmbraDomTypeSymbols["DYNAMIC_ROOT"]') &&
    dtsBundle.includes("readonly [dynamicRoot]: true") &&
    dtsBundle.includes("readonly [dynamicRoot]?: never"),
  "Global dynamicRoot symbol missing from index.d.mts",
);

const prodBundle = await readFile(join(outdir, "index.mjs"), "utf8");
const devBundle = await readFile(join(outdir, "index.dev.mjs"), "utf8");
assert(!prodBundle.includes("llms.txt"), "Package guide leaked into index.mjs");
assert(!/process\.env|__DEV__/.test(prodBundle), "Dev token leaked into index.mjs");
assert(!/process\.env|__DEV__/.test(devBundle), "Unresolved env token leaked into index.dev.mjs");
if (!minify) {
  assert(!/\bdev_/.test(prodBundle), "Dev identifier leaked into index.mjs");
}

async function bundleConsumer(contents: string) {
  const result = await build({
    absWorkingDir: root,
    stdin: {
      contents,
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
  return result.outputFiles[0].text;
}
const tier0Code = await bundleConsumer(`export {
      el,
      svg,
      bindText,
      bindProp,
      bindAttr,
      bindStyle,
      bindClassToggle,
      bindValue,
      bindChecked,
      listen,
      trackFocus,
      trackSize,
      trackPointerDrag,
      trackDragOver,
      isView,
    } from "./dist/index.mjs";`);
assert(!/@embra\/disposable|@embra\/reactivity/.test(tier0Code), "Tier 0 exports pulled peer runtime dependencies");

if (!minify) {
  const elCode = await bundleConsumer(`export { el } from "./dist/index.mjs";`);
  assert(
    !/function (bindText|bindProp|bindAttr|bindStyle|view|viewScope)\(|var listen\b/.test(elCode),
    "Static el() pulled reactive bindings or listeners",
  );
  const buttonCode = await bundleConsumer(
    `import { view } from "./dist/index.mjs"; export const button = view(s => s.h("button", "Save"));`,
  );
  assert(
    !/function (el|svg|when|each|match|cls|bindClassToggle|bindValue|bindChecked)\(/.test(buttonCode),
    "Simple button pulled unused DOM helpers",
  );
}

await writeFile(cachePath, `${JSON.stringify(mangleCache, null, 2)}\n`);
