# @xpert-ai/plugin-lark

Lark (Feishu) integration plugin for Xpert AI platform.

## Features

- Bidirectional messaging with Lark (Feishu) platform
- Webhook event handling (messages, card actions)
- Send text, markdown, and interactive card messages
- @mention detection in group chats
- Message update support (streaming)
- Middleware built-in notify tools (`LarkNotifyMiddleware`)

## Installation

This plugin is loaded automatically when placed in the plugins directory.

## Configuration

### Connect from assistant settings by QR code

In **Assistant settings → Triggers → Feishu → Connect**, scan the QR code with the
domestic Feishu client, choose an existing app or create one, and confirm the
permissions. The plugin uses
Feishu's official `PersonalAgent` app registration flow to obtain App ID and App
Secret on the server. The host saves the integration, binds the selected trigger
and starts the existing long-connection runtime without a plugin restart.

- Requires a host with generic integration QR setup and trigger quick-connect
  support. The optional `intervalIncrementSeconds` polling result lets the host
  persist Feishu's `slow_down` backoff across API instances.
- The QR setup keeps Feishu's default app picker. After scanning, choose one of
  the existing PersonalAgent apps or choose to create a new one. Feishu returns
  the selected App ID and secret; the host reuses an integration with the same
  App ID in the current organization, or creates one when a new app was chosen.
  Existing manually configured apps and international Lark still use the manual
  configuration below.
- The consent URL requests only tenant permissions for private messages, group
  mentions, bot replies, attachments, and app self-management for setup verification.
  It subscribes to `im.message.receive_v1` and `card.action.trigger`. No user OAuth
  login or user-identity permissions are requested.
- Feishu controls availability of app registration, permission approval and the
  `addons` preset. Before saving, the plugin verifies the resulting tenant scopes,
  message/callback subscriptions, bot identity and a real WebSocket connection probe.
  If app metadata omits event configuration, it checks `event_infos[].event_type`
  on the published app version instead of relying on localized event names.
  If the tenant has not applied these settings, complete them in the Feishu
  developer console, publish as required, and retry. A connected socket alone is
  not treated as sufficient setup validation.
- This preset supports private chat and group @mentions. Receiving all group
  messages or using optional directory tools requires additional permissions.
- Disconnecting the trigger persists its disabled state. New messages, historical
  conversations, card actions and buffered trigger messages cannot invoke the assistant
  until it is connected again. The integration runtime remains available to other plugin features.

The implementation follows the [official Node SDK registration flow](https://github.com/larksuite/node-sdk/tree/main/scene/registration).
The [application configuration API](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/application-v7/application-v7/application-config/patch)
has creation-source and publication restrictions, so QR setup does not silently
rewrite or publish an existing application's configuration.

To verify after loading the rebuilt plugin: open the trigger's Connect action,
scan and confirm, wait for Connected, then send a private message or @mention the
bot in a group. Confirm that the selected assistant replies. Also test cancel,
QR refresh, denied/expired authorization, and stopping the trigger.

### Manual configuration

Configure the Lark integration in the Xpert AI admin panel:

- **App ID**: Your Lark app ID
- **App Secret**: Your Lark app secret
- **Verification Token**: Token for webhook verification
- **Encrypt Key**: Key for message encryption (optional)
- **Is Lark**: Set to true for international Lark, false for Feishu (China)

## Conversation history references

Locally captured Feishu history is attached to incoming Xpert messages as a text
quote reference. The human message body preserves the current user's original
text; the model receives the referenced history as background context through
the platform's reference composition. Historical attachments remain available.
The same behavior applies to in-flight follow-ups and their recovery retries.
Previously saved message bodies are not rewritten.

## Webhook URL

```
POST /api/lark/webhook/:integrationId
```

## Migration

- `feishu_create_message` (builtin `feishu_message` toolset in `server-ai`) is deprecated.
- Use `LarkNotifyMiddleware` tools instead:
  - `lark_send_text_notification`
  - `lark_send_rich_notification`
  - `lark_update_message`
  - `lark_recall_message`
  - `lark_list_users`
  - `lark_list_chats`
- `integrationId` is resolved from middleware config (`configSchema.integrationId`).
- Recipient resolution priority:
  1. Middleware configured `recipient_id` (with optional `recipient_type`, defaults to `open_id`)
  2. Tool call parameter `recipient_id` (defaults to `open_id` type)
- Both middleware config and tool call support:
  - Literal ID values
  - System variable paths (e.g., `runtime.chatId`)
  - Mustache templates (e.g., `{{channel.foo}}`)
- **Note**: UI currently only exposes `open_id` as recipient_type option. Backend supports all types (`chat_id`, `open_id`, `user_id`, `union_id`, `email`) via direct configuration.

## License

AGPL-3.0

## Notification channel provider / 通知渠道

This native plugin registers `lark` through `@NotificationChannel`, independently of its chat channel and the SSO plugin. It owns the integration picker, `link`/`decision` modes, confirmed OAuth profile validation, directory fallback, private message/card transport and normalized callback sender evidence. The host owns permissions, delivery attempts and business decisions. Agent Plugins only declare `appConfig.notifications.channels: ["lark"]`.

The channel keeps the package-independent `lark` identifier and uses the shared strategy discovery and lifecycle through `BaseStrategyRegistry`. Cross-plugin collisions are checked during registration. Sending reuses this plugin's existing `LarkChannelStrategy`.

The provider requires the SDK/contracts build containing `NotificationChannel` and v2 decision evidence. Before publishing, release those shared packages, set this plugin's minimum peer/dev versions to the actual published release and regenerate its lockfile. Do not infer compatibility from the currently published package versions. Validate and deploy the platform, clients and this plugin as one candidate; an older host cannot load this provider. The platform migration upgrades saved configuration and retains history. Uncertain sends are not replayed, and older cards should be handled through their in-app action.

本插件通过独立的 `@NotificationChannel` 注册飞书通知渠道，提供机器人选择、发送/审批模式、已确认 OAuth 身份校验、通讯录回退、私聊消息及卡片收发。飞书 SSO 插件仍只负责认证绑定。平台负责权限、投递记录和业务审批，不解释飞书 ID 或卡片协议。

渠道保留独立于插件包名的 `lark` 标识，通过 `BaseStrategyRegistry` 复用策略发现与生命周期，在注册阶段检查跨插件名称冲突；消息发送继续复用本插件已有的 `LarkChannelStrategy`。

此 Provider 依赖包含 `NotificationChannel` 与 v2 回复证据的 SDK/contracts。发布前须先发布共享包，将插件最低 peer/dev 版本调整为该实际发布版本，再生成 lockfile；验证并协调升级平台、客户端与插件。旧宿主不能加载此 Provider。配置升级保留历史，不重发结果未知的尝试；旧卡片的待办可在站内处理。

### Localization / 国际化

Channel labels, configuration options, card instructions and feedback live in `src/i18n/{en,en-US,zh-Hans}.json`. `src/lib/i18n.ts` is the shared adapter for semantic keys and localized business labels. Card rendering uses the trusted request locale with an English fallback; connection names, message titles and declared reply commands remain unchanged.

渠道名称、配置字段、卡片提示及回执文案统一维护在 `src/i18n` 语言资源中，通过 `src/lib/i18n.ts` 读取。卡片按可信语言上下文选择语言，无支持语言时使用英文。集成名称、业务标题及 replyCommand 不翻译或改写。
