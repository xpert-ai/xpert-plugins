export type GeminiModelOptions = Record<string, unknown>

export type GeminiThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH'

const GeminiThinkingLevelScale: readonly GeminiThinkingLevel[] = [
  'MINIMAL',
  'LOW',
  'MEDIUM',
  'HIGH',
  'XHIGH',
]

// Active catalog models plus superseded/rerouted models retained for saved Assistant compatibility.
const GeminiThinkingLevelProfiles: Readonly<Record<string, readonly GeminiThinkingLevel[]>> = {
  'gemini-helium': ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
  'gemini-4-carbon': ['LOW', 'MEDIUM', 'HIGH'],
  'gemini-4-argon': ['LOW', 'MEDIUM', 'HIGH'],
  'gemini-4-neon': ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
  'gemini-4-hydrogen': ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
  'gemini-3.8-flash': ['LOW', 'MEDIUM', 'HIGH'],
  'gemini-2.5-pro': ['LOW', 'MEDIUM', 'HIGH'],
  'gemini-flash-latest': ['LOW', 'MEDIUM', 'HIGH'],
  'gemini-3.5-flash-lite': ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'],
  'gemini-2.5-flash': ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'],
  'gemini-flash-lite-latest': ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'],
}

function getThinkingLevelProfile(model?: string): readonly GeminiThinkingLevel[] | undefined {
  const key = model?.trim()
  return key ? GeminiThinkingLevelProfiles[key] : undefined
}

export function isGeminiThinkingLevelModel(model?: string): boolean {
  return getThinkingLevelProfile(model) !== undefined
}

export function normalizeGeminiThinkingLevel(
  model: string | undefined,
  level: unknown
): string | undefined {
  if (typeof level !== 'string' || !level.trim()) {
    return undefined
  }
  const upper = level.trim().toUpperCase() as GeminiThinkingLevel
  const supported = getThinkingLevelProfile(model)
  if (!supported) {
    return upper
  }
  if (supported.includes(upper)) {
    return upper
  }
  const requestedIndex = GeminiThinkingLevelScale.indexOf(upper)
  if (requestedIndex === -1) {
    return supported[0]
  }
  return supported.reduce((closest, candidate) => {
    const candidateDistance = Math.abs(GeminiThinkingLevelScale.indexOf(candidate) - requestedIndex)
    const closestDistance = Math.abs(GeminiThinkingLevelScale.indexOf(closest) - requestedIndex)
    return candidateDistance < closestDistance ? candidate : closest
  })
}

function toBoolean(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1'
}

export function toGeminiFiniteNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') {
    return undefined
  }
  const numberValue = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numberValue) ? numberValue : undefined
}

export function buildGeminiInvocationParams(
  baseParams: { tools?: unknown[]; [key: string]: unknown },
  modelOptions: GeminiModelOptions,
  model?: string
) {
  const thinkingMode = modelOptions['thinking_mode']
  const thinkingBudget = toGeminiFiniteNumber(modelOptions['thinking_budget'])
  const thinkingLevel = modelOptions['thinking_level']
  const includeThoughts = modelOptions['include_thoughts']
  const profile = getThinkingLevelProfile(model)

  let generationConfig: Record<string, unknown>

  if (profile) {
    let resolvedThinkingLevel: string | undefined
    if (typeof thinkingLevel === 'string' && thinkingLevel.trim()) {
      resolvedThinkingLevel = normalizeGeminiThinkingLevel(model, thinkingLevel)
    } else if ((thinkingMode !== undefined && !toBoolean(thinkingMode)) || thinkingBudget === 0) {
      resolvedThinkingLevel = profile[0]
    }
    const thinkingConfig =
      resolvedThinkingLevel !== undefined || includeThoughts !== undefined
        ? {
            ...(resolvedThinkingLevel !== undefined ? { thinkingLevel: resolvedThinkingLevel } : {}),
            ...(includeThoughts === undefined ? {} : { includeThoughts: toBoolean(includeThoughts) }),
          }
        : undefined
    generationConfig = Object.fromEntries(
      Object.entries({
        maxOutputTokens: toGeminiFiniteNumber(modelOptions['max_output_tokens'] ?? modelOptions['max_tokens']),
        thinkingConfig,
      }).filter(([, value]) => value !== undefined)
    )
  } else {
    const hasThinkingConfig =
      thinkingMode !== undefined ||
      thinkingBudget !== undefined ||
      thinkingLevel !== undefined ||
      includeThoughts !== undefined

    const thinkingConfig = hasThinkingConfig
      ? {
          ...(thinkingMode !== undefined && !toBoolean(thinkingMode)
            ? { thinkingBudget: 0 }
            : thinkingBudget !== undefined
              ? { thinkingBudget }
              : {}),
          ...(typeof thinkingLevel === 'string' ? { thinkingLevel: thinkingLevel.toUpperCase() } : {}),
          ...(includeThoughts === undefined ? {} : { includeThoughts: toBoolean(includeThoughts) })
        }
      : undefined

    generationConfig = Object.fromEntries(
      Object.entries({
        temperature: toGeminiFiniteNumber(modelOptions['temperature']),
        topP: toGeminiFiniteNumber(modelOptions['top_p']),
        topK: toGeminiFiniteNumber(modelOptions['top_k']),
        maxOutputTokens: toGeminiFiniteNumber(modelOptions['max_output_tokens'] ?? modelOptions['max_tokens']),
        thinkingConfig
      }).filter(([, value]) => value !== undefined)
    )
  }
  const tools = [...(baseParams.tools ?? [])]

  if (toBoolean(modelOptions['grounding'])) {
    tools.push({ googleSearch: {} })
  }
  if (toBoolean(modelOptions['url_context'])) {
    tools.push({ urlContext: {} })
  }
  if (toBoolean(modelOptions['code_execution'])) {
    tools.push({ codeExecution: {} })
  }

  return {
    ...baseParams,
    ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
    ...(tools.length ? { tools } : {})
  }
}
