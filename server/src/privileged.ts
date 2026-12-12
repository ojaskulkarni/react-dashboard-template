// Privileged handlers — host-side capabilities the sandboxed actions
// cannot do themselves. The one capability here reads this project's
// own source files from disk so the "Download library source (ZIP)"
// action can package the complete project (React client, controller
// layer, server actions, the library including its .NET side, the
// integration notes, and the tests) for the user to download, unzip on
// their Mac, and run/test locally.
//
// The read is allowlisted: a fixed set of project files and source
// directories (text files), plus the one binary the project vendors —
// vendor/space-sdk.tgz, the @hatch/space-sdk tarball the root
// package.json references with a relative file: path. The SDK is not
// published to npm, so the tarball has to travel inside the ZIP for
// an off-runtime `bun install` to resolve it; it is returned
// base64-encoded alongside the text files. Build output (dist/,
// .generated/), node_modules, the app database, and audit captures
// are never read.

import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";

export const privileged = definePrivilegedContracts({
  readProjectSource: {
    request: z.object({}),
    response: z.object({
      files: z
        .array(z.object({ path: z.string().max(400), content: z.string().max(2_000_000) }))
        .max(400),
      binaryFiles: z
        .array(z.object({ path: z.string().max(400), contentBase64: z.string().max(6_000_000) }))
        .max(20),
    }),
    capabilities: ["files.read"],
    timeoutMs: 30000,
  },
});

// Individual project files that ship in the source ZIP, relative to the
// project root.
const INCLUDE_FILES = [
  "package.json",
  "tsconfig.base.json",
  "bunfig.toml",
  "bun.lock",
  "space.json",
  "AGENTS.md",
  "DATA-PLAN.md",
  "client/index.html",
  "client/build.mjs",
  "client/tsconfig.json",
  "server/tsconfig.json",
  "vendor/README.md",
];

// Binary project files that ship in the source ZIP, relative to the
// project root, returned base64-encoded: the vendored SDK tarball the
// root package.json points at (file:./vendor/space-sdk.tgz).
const INCLUDE_BINARY_FILES = ["vendor/space-sdk.tgz"];

// Whole directories that ship in the source ZIP (walked recursively),
// relative to the project root.
const INCLUDE_DIRS = ["client/src", "server/src", "library", "drizzle"];

// Directory names never entered while walking.
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-cvm", ".generated", ".harness", "audits"]);

// Only text source files ship; anything else (images, databases,
// binaries) is skipped even inside an included directory.
const TEXT_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "mjs",
  "json",
  "md",
  "css",
  "html",
  "cs",
  "csproj",
  "sql",
  "toml",
  "txt",
]);

async function isProjectRoot(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, "library", "package.json"));
    await stat(join(dir, "client", "src", "App.tsx"));
    return true;
  } catch {
    return false;
  }
}

// This bundle is built to server/dist/privileged.js and the source file
// lives at server/src/privileged.ts — two levels up from either is the
// project root. Fall back to the working directory if that ever moves.
async function projectRoot(): Promise<string> {
  const fromModule = fileURLToPath(new URL("../../", import.meta.url));
  if (await isProjectRoot(fromModule)) return fromModule;
  if (await isProjectRoot(process.cwd())) return process.cwd();
  throw new Error("Could not locate the project folder to read the source from.");
}

async function walk(root: string, rel: string, out: { path: string; content: string }[]): Promise<void> {
  const entries = await readdir(join(root, rel), { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const childRel = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(root, childRel, out);
    } else if (entry.isFile()) {
      const ext = entry.name.includes(".") ? (entry.name.split(".").pop() ?? "") : "";
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      const content = await readFile(join(root, childRel), "utf8");
      out.push({ path: childRel, content });
    }
  }
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  async readProjectSource() {
    const root = await projectRoot();
    const files: { path: string; content: string }[] = [];
    for (const rel of INCLUDE_FILES) {
      try {
        const content = await readFile(join(root, rel), "utf8");
        files.push({ path: rel, content });
      } catch {
        // A listed file that is absent from this copy is simply left
        // out of the ZIP rather than failing the whole download.
      }
    }
    for (const dir of INCLUDE_DIRS) {
      await walk(root, dir, files);
    }
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const binaryFiles: { path: string; contentBase64: string }[] = [];
    for (const rel of INCLUDE_BINARY_FILES) {
      try {
        const bytes = await readFile(join(root, rel));
        binaryFiles.push({ path: rel, contentBase64: bytes.toString("base64") });
      } catch {
        // Same rule as the text files: an absent vendored file is left
        // out of the ZIP rather than failing the whole download.
      }
    }
    return { files, binaryFiles };
  },
});
