// Node module hooks so tests can import the app's TypeScript as-is: extensionless relative imports,
// the `@/` alias, and syntax Node's strip-only mode rejects (parameter properties). Uses the repo's own `typescript`.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(import.meta.url)("typescript");

export async function resolve(specifier, context, nextResolve) {
  const spec = specifier.startsWith("@/") ? pathToFileURL(path.join(ROOT, specifier.slice(2))).href : specifier;
  const relative = spec.startsWith(".") || spec.startsWith("file:");
  try {
    return await nextResolve(spec, context);
  } catch (e) {
    if (!relative || e?.code !== "ERR_MODULE_NOT_FOUND") throw e;
    for (const suffix of [".ts", "/index.ts"]) {
      try {
        return await nextResolve(spec + suffix, context);
      } catch {
        /* try the next candidate */
      }
    }
    throw e;
  }
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith("file:") || !url.endsWith(".ts")) return nextLoad(url, context);
  const source = await readFile(fileURLToPath(url), "utf8");
  const out = ts.transpileModule(source, {
    fileName: fileURLToPath(url),
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: false, isolatedModules: true },
  });
  return { format: "module", source: out.outputText, shortCircuit: true };
}
