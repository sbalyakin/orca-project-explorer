// Turns `orca agent models --agent <id> --json` output into the plugin's model shape.
import type { AgentModel } from '../types'

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function uniqueById(models: AgentModel[]): AgentModel[] {
  const seen = new Set<string>()
  return models.filter((model) => !seen.has(model.id) && seen.add(model.id))
}

/** Parses the JSON printed by `orca agent models --agent <id> --json`. Local probes tolerate invalid replies. */
export function parseOrcaModels(text: string, strict = false): AgentModel[] {
  let reply: unknown
  try {
    reply = JSON.parse(text)
  } catch {
    reply = null
  }
  const result = isObject(reply) && reply.ok === true ? reply.result : null
  if (!isObject(result) || !Array.isArray(result.models)) {
    if (strict) throw new Error('Invalid model list from server.')
    return []
  }
  const models: AgentModel[] = []
  for (const row of result.models) {
    if (!isObject(row) || typeof row.id !== 'string' || !row.id) continue
    const label = typeof row.label === 'string' && row.label.trim() ? row.label.trim() : row.id
    const efforts = Array.isArray(row.efforts)
      ? row.efforts.flatMap((item) => (isObject(item) && typeof item.value === 'string' && item.value ? [item.value] : []))
      : []
    const model: AgentModel = { id: row.id, label, efforts }
    if (typeof row.defaultEffort === 'string' && efforts.includes(row.defaultEffort)) {
      model.defaultEffort = row.defaultEffort
    }
    if (row.isDefault === true) model.isDefault = true
    models.push(model)
  }
  return uniqueById(models)
}
