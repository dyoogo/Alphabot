import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";

const root = process.cwd(),
  deps = join(root, ".alpha-tools", "android"),
  source = join(root, "mobile", "android");
const find = (parent, file) => {
  for (const item of readdirSync(parent, { withFileTypes: true })) {
    const target = join(parent, item.name);
    if (item.isDirectory() && existsSync(join(target, file))) return join(target, file);
  }
  throw Error(`Missing local tool ${file}`);
};
const java = find(join(deps, "jre"), "bin/java.exe"),
  keytool = java.replace(/java.exe$/, "keytool.exe");
const android = find(join(deps, "platform"), "android.jar");
const aapt = find(join(deps, "build-tools"), "aapt2.exe");
const tools = resolve(aapt, "..");
const work = mkdtempSync(join(root, ".alpha-runtime", "android-build-"));
const dirs = Object.fromEntries(
  ["classes", "gen", "dex"].map((name) => {
    const p = join(work, name);
    mkdirSync(p);
    return [name, p];
  }),
);
const run = (exe, args, cwd = root) => {
  process.stdout.write(`Running ${exe.split(/[\\/]/).at(-1)}\n`);
  execFileSync(exe, args, { cwd, env: process.env, stdio: "inherit", windowsHide: true });
};
run(aapt, ["compile", "--dir", join(source, "res"), "-o", join(work, "resources.zip")]);
run(aapt, [
  "link",
  "-o",
  join(work, "unsigned.apk"),
  "--manifest",
  join(source, "AndroidManifest.xml"),
  "-I",
  android,
  "--min-sdk-version",
  "26",
  "--target-sdk-version",
  "35",
  "--java",
  dirs.gen,
  "-A",
  join(source, "assets"),
  join(work, "resources.zip"),
]);
const files = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((item) =>
    item.isDirectory()
      ? files(join(directory, item.name))
      : item.name.endsWith(".java")
        ? [join(directory, item.name)]
        : [],
  );
run(java, [
  "-jar",
  join(deps, "ecj.jar"),
  "-8",
  "-encoding",
  "UTF-8",
  "-classpath",
  `${android};${join(deps, "zxing-core-3.5.3.jar")}`,
  "-d",
  dirs.classes,
  ...files(join(source, "src")),
  ...files(dirs.gen),
]);
function entry(name, bytes, offset) {
  const encoded = Buffer.from(name),
    data = deflateRawSync(bytes);
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(bytes.length, 22);
  local.writeUInt16LE(encoded.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(bytes.length, 24);
  central.writeUInt16LE(encoded.length, 28);
  central.writeUInt32LE(offset, 42);
  return {
    local: Buffer.concat([local, encoded, data]),
    central: Buffer.concat([central, encoded]),
  };
}
function end(count, size, offset) {
  const data = Buffer.alloc(22);
  data.writeUInt32LE(0x06054b50, 0);
  data.writeUInt16LE(count, 8);
  data.writeUInt16LE(count, 10);
  data.writeUInt32LE(size, 12);
  data.writeUInt32LE(offset, 16);
  return data;
}
const classes = [];
function collect(directory, prefix = "") {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const name = prefix + item.name;
    if (item.isDirectory()) collect(join(directory, item.name), name + "/");
    else classes.push({ name, bytes: readFileSync(join(directory, item.name)) });
  }
}
collect(dirs.classes);
let offset = 0;
const entries = classes.map((file) => {
  const result = entry(file.name, file.bytes, offset);
  offset += result.local.length;
  return result;
});
const central = Buffer.concat(entries.map((e) => e.central));
writeFileSync(
  join(work, "app-classes.jar"),
  Buffer.concat([
    ...entries.map((e) => e.local),
    central,
    end(entries.length, central.length, offset),
  ]),
);
run(java, [
  "-cp",
  join(tools, "lib", "d8.jar"),
  "com.android.tools.r8.D8",
  "--lib",
  android,
  "--min-api",
  "26",
  "--output",
  dirs.dex,
  join(work, "app-classes.jar"),
  join(deps, "zxing-core-3.5.3.jar"),
]);
const unsigned = readFileSync(join(work, "unsigned.apk"));
let endOffset = unsigned.length - 22;
while (endOffset >= 0 && unsigned.readUInt32LE(endOffset) !== 0x06054b50) endOffset--;
if (endOffset < 0) throw Error("Missing APK ZIP directory");
const centralOffset = unsigned.readUInt32LE(endOffset + 16),
  centralSize = unsigned.readUInt32LE(endOffset + 12),
  count = unsigned.readUInt16LE(endOffset + 10);
const dexEntry = entry("classes.dex", readFileSync(join(dirs.dex, "classes.dex")), centralOffset);
writeFileSync(
  join(work, "unsigned.apk"),
  Buffer.concat([
    unsigned.subarray(0, centralOffset),
    dexEntry.local,
    unsigned.subarray(centralOffset, centralOffset + centralSize),
    dexEntry.central,
    end(count + 1, centralSize + dexEntry.central.length, centralOffset + dexEntry.local.length),
  ]),
);
run(join(tools, "zipalign.exe"), [
  "-f",
  "4",
  join(work, "unsigned.apk"),
  join(work, "aligned.apk"),
]);
const passwordFile = join(deps, "preview-key-password.txt"),
  keystore = join(deps, "preview.keystore");
if (!existsSync(passwordFile))
  writeFileSync(passwordFile, randomBytes(32).toString("hex"), { mode: 0o600 });
process.env.ALPHA_ANDROID_KS_PASS = readFileSync(passwordFile, "utf8").trim();
if (!existsSync(keystore))
  run(keytool, [
    "-genkeypair",
    "-keystore",
    keystore,
    "-storepass:env",
    "ALPHA_ANDROID_KS_PASS",
    "-keypass:env",
    "ALPHA_ANDROID_KS_PASS",
    "-alias",
    "alpha-preview",
    "-keyalg",
    "RSA",
    "-keysize",
    "2048",
    "-validity",
    "3650",
    "-dname",
    "CN=Alpha Studio Preview, OU=Development, O=Alpha Studio, C=BR",
  ]);
const output = join(root, ".alpha-runtime", "AlphaStudio-Mobile-preview.apk");
run(java, [
  "-jar",
  join(tools, "lib", "apksigner.jar"),
  "sign",
  "--ks",
  keystore,
  "--ks-key-alias",
  "alpha-preview",
  "--ks-pass",
  "env:ALPHA_ANDROID_KS_PASS",
  "--key-pass",
  "env:ALPHA_ANDROID_KS_PASS",
  "--out",
  output,
  join(work, "aligned.apk"),
]);
run(java, [
  "-jar",
  join(tools, "lib", "apksigner.jar"),
  "verify",
  "--verbose",
  "--print-certs",
  output,
]);
run(join(tools, "aapt.exe"), ["dump", "badging", output]);
delete process.env.ALPHA_ANDROID_KS_PASS;
writeFileSync(
  join(root, ".alpha-runtime", "android-build.json"),
  JSON.stringify(
    {
      output,
      work,
      minSdk: 26,
      targetSdk: 35,
      previewSigned: true,
      deviceTested: false,
      realPairing: false,
    },
    null,
    2,
  ),
);
console.log(`Built signed Android preview: ${output}`);
