import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

const root = process.cwd();
const packages = [];
async function scan(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || !entry.isDirectory()) continue;
    const path = join(directory, entry.name);
    if (entry.name.startsWith("@")) {
      await scan(path);
      continue;
    }
    let manifest;
    try {
      manifest = JSON.parse(await readFile(join(path, "package.json"), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    const notices = [];
    for (const file of await readdir(path)) {
      if (!/^(licen[sc]e|notice|copying|copyright)(\.|$)/iu.test(file)) continue;
      try {
        const bytes = await readFile(join(path, file));
        notices.push({
          path: relative(root, join(path, file)).replaceAll("\\", "/"),
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
      } catch (error) {
        if (error.code !== "EISDIR") throw error;
      }
    }
    const license = manifest.license ?? manifest.licenses ?? "UNKNOWN";
    packages.push({
      name: manifest.name,
      version: manifest.version,
      license,
      manifest: relative(root, join(path, "package.json")).replaceAll("\\", "/"),
      notices,
      scripts: manifest.scripts ?? {},
      reviewRequired:
        license === "UNKNOWN" ||
        /SEE LICENSE|UNLICENSED|proprietary|AGPL|GPL/iu.test(JSON.stringify(license)),
    });
    try {
      await scan(join(path, "node_modules"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}
await scan(join(root, "node_modules"));
packages.sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
const result = {
  generatedAt: new Date().toISOString(),
  scope: "Installed packages on this host; not a legal determination or all-platform inventory",
  count: packages.length,
  packages,
};
await writeFile(
  join(root, "docs/audit/dependency-licenses.json"),
  `${JSON.stringify(result, null, 2)}\n`,
);
console.log(
  JSON.stringify(
    {
      count: packages.length,
      reviewRequired: packages
        .filter((p) => p.reviewRequired)
        .map((p) => ({ name: p.name, version: p.version, license: p.license })),
    },
    null,
    2,
  ),
);
