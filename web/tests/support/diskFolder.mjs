// A folder on this PC as a SourceFolder, for tests and tools run with Node.
// The site itself reads the folder a host picks in the browser instead.
import fs from "node:fs";
import path from "node:path";
import { isUsefulFile, isUsefulFolder } from "../../src/lib/mapReader/gameFiles.ts";

export function diskFolder(root, name = path.basename(root)) {
  const files = [];
  const walk = (folder, prefix) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isDirectory()) {
        if (isUsefulFolder(relative)) walk(path.join(folder, entry.name), relative + "/");
      } else if (isUsefulFile(relative)) files.push(relative);
    }
  };
  walk(root, "");
  return { name, files, read: async (file) => new Uint8Array(await fs.promises.readFile(path.join(root, file))) };
}
