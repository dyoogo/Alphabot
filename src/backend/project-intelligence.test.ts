// @vitest-environment node
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inspectProject, PROJECT_SCAN_LIMITS } from "./project-intelligence";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

async function project(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "alpha-intel-"));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, ...rel.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  return root;
}

const ids = (profile: Awaited<ReturnType<typeof inspectProject>>) =>
  profile.stacks.map((item) => item.id);

describe("inspectProject", () => {
  it("detects a TypeScript web app, its package manager and its scripts", async () => {
    const root = await project({
      "package.json": JSON.stringify({
        scripts: { dev: "vite", build: "vite build", test: "vitest run", lint: "biome check ." },
        dependencies: { react: "^19.0.0" },
        devDependencies: { vite: "^7.0.0", typescript: "^5.9.0", vitest: "^4.0.0" },
      }),
      "bun.lock": "",
      "src/main.tsx": "",
      "src/app.ts": "",
      "node_modules/react/index.js": "",
      ".github/workflows/ci.yml": "on: push",
      "README.md": "# app",
    });
    const profile = await inspectProject(root);
    expect(ids(profile)).toEqual(
      expect.arrayContaining(["node", "react", "vite", "typescript", "vitest"]),
    );
    expect(profile.stacks.find((s) => s.id === "react")).toMatchObject({
      version: "^19.0.0",
      evidence: "package.json",
    });
    expect(profile.stacks.find((s) => s.id === "node")?.detail).toBe("package manager: bun");
    expect(profile.commands).toEqual(
      expect.arrayContaining([
        { kind: "test", command: "bun run test", source: "package.json" },
        { kind: "build", command: "bun run build", source: "package.json" },
        { kind: "lint", command: "bun run lint", source: "package.json" },
        { kind: "run", command: "bun run dev", source: "package.json" },
      ]),
    );
    expect(profile.languages[0]).toEqual({ name: "TypeScript", files: 2 });
    // Dependencies are skipped, not counted as project code.
    expect(profile.languages.some((l) => l.name === "JavaScript")).toBe(false);
    expect(profile.skippedDirectories).toContain("node_modules");
    expect(profile.ci).toEqual([".github/workflows/ci.yml"]);
    expect(profile.docs).toContain("README.md");
  });

  it("detects Unity version, packages and test assemblies without reading the Library", async () => {
    const root = await project({
      "ProjectSettings/ProjectVersion.txt":
        "m_EditorVersion: 6000.0.32f1\nm_EditorVersionWithRevision: 6000.0.32f1 (abc)\n",
      "Packages/manifest.json": JSON.stringify({
        dependencies: {
          "com.unity.inputsystem": "1.11.2",
          "com.unity.test-framework": "1.4.5",
        },
      }),
      "Assets/Scripts/Player.cs": "",
      "Assets/Tests/EditMode/Tests.asmdef": "{}",
      "Library/huge.cache": "",
    });
    const profile = await inspectProject(root);
    expect(profile.stacks.find((s) => s.id === "unity")).toMatchObject({
      version: "6000.0.32f1",
      evidence: "ProjectSettings/ProjectVersion.txt",
    });
    expect(profile.stacks.find((s) => s.id === "unity-packages")?.detail).toContain(
      "Test Framework",
    );
    expect(ids(profile)).toContain("unity-tests");
    expect(profile.skippedDirectories).toContain("Library");
    expect(profile.warnings.join(" ")).toContain("batch mode");
  });

  it("detects Unreal, CMake with Vulkan and tests, .NET, Rust, Go, Python and Android", async () => {
    const root = await project({
      "Game/Game.uproject": JSON.stringify({
        EngineAssociation: "5.5",
        Modules: [{ Name: "Game" }],
        Plugins: [{ Name: "EnhancedInput" }, { Name: "GameplayAbilities" }],
      }),
      "engine/CMakeLists.txt":
        "cmake_minimum_required(VERSION 3.25)\nfind_package(Vulkan REQUIRED)\nenable_testing()\nadd_subdirectory(src)",
      "engine/src/CMakeLists.txt": "add_library(core core.cpp)",
      "engine/src/core.cpp": "",
      "tools/Tool.csproj":
        '<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="xunit" /></ItemGroup></Project>',
      "crate/Cargo.toml": "[package]\nname='x'",
      "svc/go.mod": "module x\n\ngo 1.23\n",
      "ml/pyproject.toml": "[project]\ndependencies=['torch','fastapi']\n[tool.pytest.ini_options]",
      "mobile/app/build.gradle.kts": 'plugins { id("com.android.application") }',
      "mobile/app/gradlew.bat": "",
    });
    const profile = await inspectProject(root);
    expect(profile.stacks.find((s) => s.id === "unreal")).toMatchObject({
      version: "5.5",
      detail: "1 C++ modules, 2 plugins listed",
    });
    // Only the top-level CMakeLists of the tree is an entry point.
    expect(profile.stacks.filter((s) => s.id === "cmake")).toEqual([
      { id: "cmake", name: "CMake", evidence: "engine/CMakeLists.txt", version: ">= 3.25" },
    ]);
    expect(ids(profile)).toEqual(
      expect.arrayContaining([
        "vulkan",
        "dotnet",
        "rust",
        "go",
        "python",
        "pytorch",
        "fastapi",
        "android",
      ]),
    );
    const commands = profile.commands.map((c) => c.command);
    expect(commands).toEqual(
      expect.arrayContaining([
        "(cd engine) ctest --test-dir build",
        'dotnet test "tools/Tool.csproj"',
        "(cd crate) cargo test",
        "(cd svc) go test ./...",
        "(cd ml) python -m pytest",
        "(cd mobile/app) gradlew test",
      ]),
    );
    expect(profile.stacks.find((s) => s.id === "go")?.version).toBe("1.23");
  });

  it("lists sensitive files by path without reading them", async () => {
    const secret = "SYNTHETIC_SECRET_VALUE_12345";
    const root = await project({
      ".env": `TOKEN=${secret}`,
      "certs/server.pem": secret,
      "android/release.keystore": secret,
      "src/index.js": "",
    });
    const profile = await inspectProject(root);
    expect(profile.sensitive.sort()).toEqual(
      [".env", "android/release.keystore", "certs/server.pem"].sort(),
    );
    expect(JSON.stringify(profile)).not.toContain(secret);
    expect(profile.warnings.join(" ")).toContain("Sensitive");
  });

  it("does not follow symbolic links or junctions out of the project", async () => {
    const outside = await project({
      "package.json": JSON.stringify({ dependencies: { vue: "3" } }),
    });
    const root = await project({ "src/a.py": "" });
    try {
      await symlink(outside, join(root, "linked"), "junction");
    } catch {
      return; // Links unavailable on this host; nothing to verify.
    }
    const profile = await inspectProject(root);
    expect(ids(profile)).not.toContain("vue");
    expect(profile.stacks).toEqual([]);
  });

  it("stops at the entry limit and reports the scan as incomplete", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 30; i++) files[`f${i}.ts`] = "";
    const root = await project(files);
    const profile = await inspectProject(root, { ...PROJECT_SCAN_LIMITS, maxEntries: 10 });
    expect(profile.truncated).toBe(true);
    expect(profile.entriesScanned).toBe(10);
    expect(profile.warnings.join(" ")).toContain("incomplete");
  });

  it("ignores tool caches in hidden folders and deeply nested vendored manifests", async () => {
    const root = await project({
      "package.json": JSON.stringify({ dependencies: { "solid-js": "1" } }),
      ".alpha-tools/bun-cache/.tmp/x/package.json": JSON.stringify({
        devDependencies: { jest: "30" },
      }),
      ".cache/pkg/Cargo.toml": "[package]",
      "vendor/a/b/c/package.json": JSON.stringify({ dependencies: { express: "4" } }),
      "packages/web/package.json": JSON.stringify({ dependencies: { vue: "3" } }),
      ".github/workflows/ci.yml": "on: push",
    });
    const profile = await inspectProject(root);
    expect(ids(profile)).toEqual(expect.arrayContaining(["solid-js", "vue"]));
    expect(ids(profile)).not.toContain("jest");
    expect(ids(profile)).not.toContain("rust");
    expect(ids(profile)).not.toContain("express");
    expect(profile.ci).toEqual([".github/workflows/ci.yml"]);
    expect(profile.skippedDirectories).toEqual(expect.arrayContaining([".alpha-tools", ".cache"]));
  });

  it("rejects a path that is not a directory", async () => {
    const root = await project({ "file.txt": "" });
    await expect(inspectProject(join(root, "file.txt"))).rejects.toThrow("not a directory");
  });
});
