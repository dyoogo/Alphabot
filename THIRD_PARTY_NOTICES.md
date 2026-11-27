# Third-party notices

Alpha Studio AI is being developed from OpenBot v0.1.11, commit e9cae2ac7c83936a6e7d22c820e9d7ec0726d880, licensed Apache-2.0. Original LICENSE and NOTICE are preserved verbatim. OpenBot copyright: 2026 Norbert Bodziony. This product includes software developed by Norbert Bodziony.

No code from later upstream/fork revisions has been imported. See docs/audit/UPSTREAM_PROVENANCE.md.

Dependency licenses are separate obligations. An installed-package manifest inventory and license-file references is recorded in docs/audit/dependency-licenses.json. Missing declarations, proprietary SDK terms and bundled native runtime notices require review before distribution. A package's SPDX metadata is evidence for triage, not a completed legal determination.

Electron and Chromium notices must ship with the final product (the existing packaging copies Electron LICENSE and LICENSES.chromium.html). Preserve provider and dependency license texts where required. No installer is approved for distribution at this stage.

## Dependency inventory result

Installed-package scan: 547 manifest entries including nested packages. Two entries require explicit terms review: @anthropic-ai/claude-agent-sdk 0.3.228 and @anthropic-ai/claude-agent-sdk-win32-x64 0.3.228. Their distributed LICENSE/README references Anthropic agreements; they are not relicensed by the app's Apache-2.0 license. See ALPHA_PROVIDER_INTEGRATION.md and https://code.claude.com/docs/en/legal-and-compliance. Other entries' declared licenses and license/notice-file SHA-256 hashes are recorded in docs/audit/dependency-licenses.json. This inventory covers installed packages on this host, not every optional platform artifact or a complete redistribution clearance.
