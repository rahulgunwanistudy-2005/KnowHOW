import { readdir, readFile } from "node:fs/promises";

const source = new URL("../apps/forge/static/ui/src/", import.meta.url);
for (const file of await readdir(source, { recursive: true })) {
  if (!/\.(css|tsx?|jsx?)$/.test(file)) continue;
  const contents = await readFile(new URL(file, source), "utf8");
  if (/#[\da-f]{3,6}\b/i.test(contents)) {
    console.error(`Use Atlassian color tokens in ${file}.`);
    process.exitCode = 1;
  }
}
