# @xpert-ai/plugin-mail-connector

Standard IMAP/SMTP Mail connector plugin for XpertAI supporting corporate and custom mailboxes.

## Features

- **Connector Provider**: `mail` (`authorizationModes: ['shared']`, auth method `imap_smtp`)
- **Hidden Runtime Middleware**: `ConnectorRuntime:mail` providing 7 agent tools:
  - `list_mail_folders`
  - `search_emails` (supports `hasAttachment` filtering)
  - `get_email` (plain text, sanitized HTML, decoded attachments with `isInline` / `contentId`)
  - `download_email_attachment` (writes to current-scope Workspace Files, up to 25 MiB after decoding)
  - `send_email` (with `operationId` idempotency and two-step confirmation)
  - `reply_email` (preserves `In-Reply-To` and `References`, with confirmation)
  - `set_email_flags` (`\Seen` and `\Flagged`)
- **Deterministic Backend APIs** exported from `@xpert-ai/plugin-mail-connector`:
  - `parseMailConnectorCredential`
  - `MailProtocolService.fetchIncrementalMessages` (`UIDVALIDITY` + `UID (lastSeenUid+1):*` watermark cursor)
  - `MailProtocolService.downloadAttachmentBuffer`
  - `MailProtocolService.sendDeterministicEmail`

## Mailbox contracts in 0.1.2

- Read operations use IMAP only. `getMessage` and `getEmail` share the same read operation. Use the `email` and `accountFingerprint` returned by `fetchIncrementalMessages` to identify the current account during sync. Explicit `verifyConnection` and initial connection still verify both protocols.
- Keep incremental UID watermarks per account, folder and UIDVALIDITY. An ISO timestamp includes messages received at that instant or later. The connector checks INTERNALDATE first, then the envelope date. Undated messages are skipped for timestamp queries. Date-only queries retain IMAP calendar-day semantics. The cursor advances over scanned candidates including filtered ones.
- Message references and search cursors expire on account or UIDVALIDITY changes. Refresh old v1 references on `MAIL_REFERENCE_STALE`. Pass the opaque `messageRef` and `attachmentId` together for downloads. For raw UID locators, pass the original account fingerprint in `accountFingerprint`. Omitting this optional field selects the current account directly. Reference hashes protect against accidental mismatches. The host must still enforce authorization and pin the binding.
- `encodedSizeBytes` is the BODYSTRUCTURE transfer size. Base64 metadata estimates decoded bytes using 76 columns, CRLF and up to two padding bytes. `estimatedDecodedSizeBytes` reports this estimate. The compatibility field `sizeBytes` is omitted for ambiguous over-limit estimates and encodings with unknown expansion. The download result reports the exact decoded length. Smaller caller limits apply, with a maximum of 25 MiB. Treat `originalFilename` as untrusted metadata. Only use the sanitized `filename` for storage.
- From and Reply-To remain ordered arrays of addresses. Callers must explicitly resolve ambiguous recipients. Handle SMTP failures via `error.code`, including `MAIL_RECIPIENT_REJECTED`, `MAIL_SEND_REJECTED`, `MAIL_AUTH_FAILED` and `MAIL_CONNECTION_TIMEOUT`. A timeout alone does not establish whether a delivery was accepted.
- The host owns password storage and must compare equivalent public form values before resolving a blank password. `normalizeMailSettings` returns canonical public fields. Trusted in-process callers can pass a previous credential for the same active binding as the second argument of `connect`. Changed settings require a fresh password. No passwords are cached in the strategy.
