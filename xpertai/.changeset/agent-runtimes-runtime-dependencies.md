---
'@xpert-ai/plugin-agent-runtimes': patch
---

Declare LangChain Core, NestJS Common, Zod, reflect-metadata and RxJS as runtime dependencies so Agent Runtimes installations resolve these libraries without relying on host-provided or transitive dependencies. Keep the Xpert SDK, contracts and Claude Agent SDK peer dependencies unchanged.
