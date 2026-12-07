---
"@xpert-ai/plugin-lark": minor
---

Register Feishu as a notification channel provider, including configuration descriptors, scoped identity resolution, private messages and card decisions. Move Feishu-specific notification rules out of the platform. Requires the coordinated notification-provider SDK/contracts release; update the minimum peer versions and lockfile to that published release before publishing this plugin; upgrade the host and clients together and migrate notification settings before restoring workers. Callbacks use the versioned channel-decisions.v2 capability.
