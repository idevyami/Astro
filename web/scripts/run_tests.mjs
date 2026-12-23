import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const outFile = join(process.cwd(), ".tmp_astro_tests.mjs");
try {
  await build({
    entryPoints: ["tests/astro_core.test.ts"],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });
  const res = spawnSync(process.execPath, ["--test", outFile], { stdio: "inherit" });
  process.exitCode = res.status ?? 1;
} finally {
  try { rmSync(outFile, { force: true }); } catch {}
}
