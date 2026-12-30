// Lets a test load files of the site that import with "@/": they are read as
// they are, only the database is a stand-in (`globalThis.__siteDb`).
import { register } from "node:module";

const root = new URL("../../src/", import.meta.url).href;
export const openSite = () =>
  register(
    `data:text/javascript,${encodeURIComponent(`
import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
const stub = (code) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
export async function resolve(specifier, context, next) {
  if (specifier === "@/lib/db") return stub("export const getPool = () => globalThis.__siteDb; export class DatabaseConfigError extends Error {}");
  if (/^next\\/\\w+$/.test(specifier)) return next(specifier + ".js", context);
  const near = /^\\.\\.?\\//.test(specifier) && context.parentURL?.startsWith(${JSON.stringify(root)});
  if (specifier.startsWith("@/") || near) {
    const url = near ? new URL(specifier, context.parentURL).href : ${JSON.stringify(root)} + specifier.slice(2);
    for (const end of ["", ".ts", ".tsx", "/index.ts"]) if (/\\.[a-z]+$/.test(url + end) && existsSync(fileURLToPath(url + end))) return next(url + end, end || /ts$/.test(url) ? context : { ...context, importAttributes: { type: "json" } });
  }
  return next(specifier, context);
}
export async function load(url, context, next) {
  // Some of the site's files use TypeScript that has to be rewritten, not just taken out.
  if (/^file:.*\\/src\\/.*\\.tsx?$/.test(url)) return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), { mode: "transform" }) };
  return next(url, url.endsWith(".json") ? { ...context, importAttributes: { type: "json" } } : context);
}`)}`,
);
