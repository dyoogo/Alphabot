# Alpha privacy

Status: baseline audit; Alpha Private/Hybrid/Performance are not implemented.

The baseline has no required OpenBot cloud account or app telemetry service identified in initial source inspection. This is not proof of no network traffic. Codex and Claude perform external inference; browser pages and plugins may contact external services.

Observed destinations: packaged updates target GitHub/NorbertBodziony/openbot; help targets that upstream's main branch; feedback/message links target X; new browser address defaults to Google; rendered conversation links load remote favicon images. Audit dependency behavior, browser sessions, MCP and subprocesses separately.

Development updates are disabled by the original packaged-build gate. Packaged update checks are scheduled after 12 seconds and every four hours. Before Alpha packaging, disable upstream update feeds and automatic checks. Do not replace them with an unconfigured Alpha endpoint.

Audit runs must use synthetic local data, with no copied credentials or provider turns. Dependencies require registry/download access. A blocked Electron request log is only evidence of Electron traffic during that run; it is not an OS-wide egress guarantee.

Local embeddings must be opt-in and local by default. Project memory must never cross project boundaries automatically. External inference requires an explicit, accurate data-processing disclosure.
