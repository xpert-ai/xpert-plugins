---
'@xpert-ai/plugin-spaces': minor
'@xpert-ai/plugin-markdown-editor': minor
---

Make the project library available to every project type and allow project members to open and edit content without configuring an Assistant. Preserve project permissions, shared files and versions, while keeping Agent tools and AI actions behind the Assistant capability boundary.

Declare plugin-owned runtime dependencies explicitly; keep NestJS as host-provided peers so isolated installations share the host framework. Requires a host loader that supplies the declared @nestjs/common and @nestjs/core peers.
