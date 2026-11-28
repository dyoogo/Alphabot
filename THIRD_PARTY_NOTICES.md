# Third-party notices

Alpha Studio AI is being developed from OpenBot v0.1.11, commit e9cae2ac7c83936a6e7d22c820e9d7ec0726d880, licensed Apache-2.0. Original LICENSE and NOTICE are preserved verbatim. OpenBot copyright: 2026 Norbert Bodziony. This product includes software developed by Norbert Bodziony.

No code from later upstream/fork revisions has been imported. See docs/audit/UPSTREAM_PROVENANCE.md.

Dependency licenses are separate obligations. An installed-package manifest inventory and license-file references is recorded in docs/audit/dependency-licenses.json. Missing declarations, proprietary SDK terms and bundled native runtime notices require review before distribution. A package's SPDX metadata is evidence for triage, not a completed legal determination.

Electron and Chromium notices must ship with the final product (the existing packaging copies Electron LICENSE and LICENSES.chromium.html). Preserve provider and dependency license texts where required. No installer is approved for distribution at this stage.

## Dependency inventory result

The Android companion includes ZXing Core 3.5.3 (Apache-2.0); its complete notices are in the APK's assets/THIRD_PARTY_NOTICES.txt. The desktop mobile resources retain the cloudflared Apache-2.0 license and Nayuki QR Code Generator MIT notice.

The project connector client uses the installed Model Context Protocol TypeScript SDK 1.30.0 (MIT, Copyright 2024 Anthropic, PBC). Its complete license is shipped in resources/mobile/LICENSE-mcp-sdk.txt. No Rakazo source was imported for this integration.

Local voice transcription uses the official whisper.cpp v1.9.2 Windows CPU runtime (MIT, ggml authors) and multilingual Whisper base weights (MIT, OpenAI). Complete license texts ship in resources/audio/LICENSE-whisper-cpp.txt and LICENSE-whisper-model.txt. The SDL2 library and capture/server examples from the download are excluded. Runtime/model files are checked against pinned SHA-256 digests before execution; this does not change their licenses.

Installed-package scan: 547 manifest entries including nested packages. Two entries require explicit terms review: @anthropic-ai/claude-agent-sdk 0.3.228 and @anthropic-ai/claude-agent-sdk-win32-x64 0.3.228. Their distributed LICENSE/README references Anthropic agreements; they are not relicensed by the app's Apache-2.0 license. See ALPHA_PROVIDER_INTEGRATION.md and https://code.claude.com/docs/en/legal-and-compliance. Other entries' declared licenses and license/notice-file SHA-256 hashes are recorded in docs/audit/dependency-licenses.json. This inventory covers installed packages on this host, not every optional platform artifact or a complete redistribution clearance.
