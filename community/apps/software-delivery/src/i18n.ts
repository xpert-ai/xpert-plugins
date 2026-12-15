import en from './locales/en.json' with { type: 'json' }
import zhHans from './locales/zh-Hans.json' with { type: 'json' }

export type MessageKey = keyof typeof en

const catalogs: Record<'en_US' | 'zh_Hans', Record<MessageKey, string>> = {
  en_US: en,
  zh_Hans: zhHans,
}

export function localizedText(key: MessageKey) {
  return { en_US: catalogs.en_US[key], zh_Hans: catalogs.zh_Hans[key] }
}

export function text(
  key: MessageKey,
  locale?: string,
  values: Record<string, string | number> = {},
) {
  const language = locale?.replace(/_/g, '-').toLowerCase()
  const catalog = language && /^(zh|zh-hans(?:-[a-z]{2})?|zh-cn|zh-sg)$/.test(language)
    ? catalogs.zh_Hans
    : catalogs.en_US
  return catalog[key].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )
}
