---
'@xpert-ai/plugin-tongyi': patch
---

Add `credential_mode` access mode switching for Alibaba Cloud Model Studio Token Plan (`token_plan`) and legacy Coding Plan (`coding_plan`) endpoints alongside pay-as-you-go API keys, and wrap credential validation failures in `CredentialsValidateFailedError` so upstream 401 errors do not return HTTP 401 to the host UI.
