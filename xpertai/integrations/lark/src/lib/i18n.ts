import { createI18nInstance, RequestContext } from '@xpert-ai/plugin-sdk';
import { i18n as I18nInstance, TOptions } from 'i18next';
import { resolveI18nText, type NotificationLabel } from '@xpert-ai/contracts';
import type messages from '../i18n/en.json';

let i18nObject: I18nInstance = null;
export function translate(key: string, options?: TOptions) {
  options = options || {};
  options.lng = language(options.lng);
  return i18nObject?.t(key, options) || (typeof options.defaultValue === 'string' ? options.defaultValue : key);
}

export async function initI18n(pluginDir: string): Promise<void> {
  i18nObject = await createI18nInstance(pluginDir);
}

export function notificationText(key: keyof typeof messages.integration.Lark.Notification, options?: TOptions): string {
  return translate(`integration.Lark.Notification.${key}`, options);
}

export function notificationLabel(key: keyof typeof messages.integration.Lark.Notification): NotificationLabel {
  return {
    en_US: notificationText(key, { lng: 'en-US' }),
    zh_Hans: notificationText(key, { lng: 'zh-Hans' })
  };
}

export function localizedText(value: unknown): string {
  return resolveI18nText(value, language()) ?? '';
}

function language(preferred: string = RequestContext.getLanguageCode()): string {
  return i18nObject?.hasResourceBundle(preferred, 'default') ? preferred : 'en';
}
