# Alpha build report

Audit date: 2026-11-26, America/Sao_Paulo. Baseline and corrected production builds passed.

Toolchain: Windows 11 Home x64, Node v26.13.0, project-local Bun 1.3.11, Git 2.56.0.windows.4. Original lockfile preserved: Electron 43.4.0, electron-vite 5.0.0, SolidJS 1.9.14, TypeScript 5.9.3.

| Command / recorded label | Exit | Observed result |
| --- | --- | --- |
| git fetch --depth 1 origin tag v0.1.11 | 0 | Authorized tag obtained |
| git switch -c alpha/development v0.1.11 | 0 | Development branch created |
| npm install --prefix .alpha-tools --no-audit --no-fund --ignore-scripts @oven/bun-windows-x64@1.3.11 | 0 | Local Bun installed |
| Bun frozen install, G: cache | interrupted | EINVAL cache rename; only its process stopped |
| Bun frozen install, TEMP cache, --backend copyfile --ignore-scripts | 0 | 510 packages installed, 287.20 seconds |
| dependency-licenses | 0 | 547 installed manifests audited, two license findings |
| electron-install | 0 | Reviewed official download/extract script; checksum verification preserved |
| original-build / bun run build | 0 | Unchanged original main/preload/renderer built |
| original-runtime, logging, ESM and local-profile attempts | 2147483651 | Electron crash before ready when executable was on G: |
| original-runtime-local-binary | 1 | Original window opened; harness text assertion failed; startup probe failure observed |
| original-runtime-isolated | 0 | Original screen/IPC captured; unavailable fixture providers; no real inference |
| original-browser-smoke | 0 | Real loopback browser actions, persistence, screenshot and download verified |
| final-check / bun run check | 0 | Lint, both typechecks, 132 tests, browser smoke and production build passed |
| Alpha Windows packaging/installer | NOT_RUN | No Alpha executable/installer/signature generated |

## Artifacts

Final build: out/main/index.js (207.98 kB), out/preload/index.cjs (7.56 kB), out/renderer/index.html, renderer CSS (91.40 kB) and JS (247.84 kB). Generated build outputs remain ignored. These are build assets, not an installable release. Evidence: original-startup.png, original-runtime.json, electron-local-copy.json, environment.json, dependency-licenses.json and commands.jsonl in docs/audit.

## Local runtime workaround

Electron's installed distribution was copied verbatim to TEMP/alpha-studio-electron-43.4.0. Both electron.exe files have SHA-256 BAB31519EE1BC5B490CAF7844E2B1DBCD4F7BB49A13039103952AB381C02ADE4. Copying only the synthetic profile to TEMP did not resolve the crash; copying the binary did. This narrows the failure to execution location/environment but does not establish an underlying Windows/volume root cause.

For reproducibility on this host, set ELECTRON_OVERRIDE_DIST_PATH to that existing TEMP runtime, prepend the local Bun directory to this shell's PATH, unset ELECTRON_RUN_AS_NODE and run bun run check. No --no-sandbox flag, disabled web security, GPU benchmark or OS permission change was used. The browser smoke launcher now resolves Electron's actual binary through its official package rather than spawning the extensionless .bin shim on Windows.

The user explicitly authorized releasing the old hardware:heavy reservation. New build reservations were held for this task and released after completion. No heavy compiler process was found during the initial lock investigation. No publishing, global tool installation or destructive Git operation occurred.
