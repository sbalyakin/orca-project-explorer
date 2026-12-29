// Orca's project groups. Neither the plugin host nor the CLI has them, so all goes through internal calls; their shapes are in docs/host-api.md.
import { mayHaveHappened, type OrcaLink } from './orca-link'
import { normalizeBadgeColor } from './repo-mark'
import type { ProjectGroup } from './types'

type Raw = Record<string, unknown>

/** The groups, and the id of each grouped project's group by the project's id. */
export type OrcaGroups = { groups: ProjectGroup[]; groupOf: ReadonlyMap<string, string> }

/** The tree waits for the groups, so a slow answer must not hold it. */
const TREE_TIMEOUT_MS = 1000

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null

async function list(link: OrcaLink, method: string, name: string, params: Raw = {}, timeoutMs?: number): Promise<Raw[]> {
  const answer = await link.runtime(method, params, timeoutMs)
  const found = isRaw(answer) ? answer[name] : undefined
  if (!Array.isArray(found)) throw new Error(`${method} answered no ${name}`)
  return found.filter(isRaw)
}

const listGroups = (link: OrcaLink, timeoutMs?: number): Promise<Raw[]> => list(link, 'projectGroup.list', 'groups', {}, timeoutMs)
/** Without the icons, which are hundreds of KB. */
const listRepos = (link: OrcaLink, timeoutMs?: number): Promise<Raw[]> => list(link, 'repo.list', 'repos', { deferInlineIcons: true }, timeoutMs)
const listFolderWorkspaces = (link: OrcaLink): Promise<Raw[]> => list(link, 'folderWorkspace.list', 'folderWorkspaces')

/** Reads the groups for the tree; rejects when either list cannot be read. */
export async function readGroups(link: OrcaLink): Promise<OrcaGroups> {
  const [groups, repos] = await Promise.all([listGroups(link, TREE_TIMEOUT_MS), listRepos(link, TREE_TIMEOUT_MS)])
  // Orca drops a repeated id too, where it joins the lists of several hosts.
  const byId = new Map<string, ProjectGroup>()
  for (const { id, name, color } of groups) {
    if (typeof id !== 'string' || typeof name !== 'string') continue
    const kept = normalizeBadgeColor(color)
    byId.set(id, { id, name, ...(kept ? { color: kept } : {}) })
  }
  for (const group of byId.values()) {
    const gone = withGroupsUnder(groups, group.id)
    const inside = [...byId.keys()].filter((id) => id !== group.id && gone.has(id))
    if (inside.length > 0) group.inside = inside
  }
  return {
    groups: [...byId.values()],
    groupOf: new Map(repos.flatMap(({ id, projectGroupId }) => (typeof id === 'string' && typeof projectGroupId === 'string' ? [[id, projectGroupId] as const] : [])))
  }
}

async function change(link: OrcaLink, method: string, params: Raw): Promise<Raw> {
  const answer = await link.runtime(method, params).catch((error: Error) => {
    throw new Error(
      mayHaveHappened(error)
        ? 'Orca did not answer in time and may still have changed the group. The tree is read again to show what happened.'
        : `Could not change the group: ${error.message}`
    )
  })
  return isRaw(answer) ? answer : {}
}

const move = (link: OrcaLink, projectId: string, groupId: string | null): Promise<Raw> => change(link, 'projectGroup.moveProject', { repo: `id:${projectId}`, groupId })

const NO_GROUP = 'Orca no longer has this group'

/**
 * Deletes a group the person's action has emptied, unless something of it is left: Orca deletes a group with the groups under it and
 * its folder workspaces. One that has a folder of its own stays too. Never rejects: answers why the group could not be deleted.
 */
async function deleteEmptied(link: OrcaLink, groupId: string): Promise<string | undefined> {
  try {
    const [groups, repos, folders] = await Promise.all([listGroups(link), listRepos(link), listFolderWorkspaces(link)])
    const isLeft =
      groups.find(({ id }) => id === groupId)?.parentPath !== null ||
      groups.some(({ parentGroupId }) => parentGroupId === groupId) ||
      [...repos, ...folders].some(({ projectGroupId }) => projectGroupId === groupId)
    if (!isLeft) await change(link, 'projectGroup.delete', { groupId })
    return undefined
  } catch (error) {
    return `The empty group stays in Orca. ${(error as Error).message}`
  }
}

/** Moves a project to a group, or out of its group with null, and deletes the group it has left if that emptied it. Answers why that deletion failed. */
export async function moveToGroup(link: OrcaLink, projectId: string, groupId: string | null): Promise<string | undefined> {
  const [groups, repos] = await Promise.all([listGroups(link), listRepos(link)])
  // Orca would take the project out of its group instead, and say nothing.
  if (groupId !== null && !groups.some(({ id }) => id === groupId)) throw new Error(NO_GROUP)
  const before = repos.find(({ id }) => id === projectId)?.projectGroupId
  await move(link, projectId, groupId)
  return typeof before === 'string' && before !== groupId ? deleteEmptied(link, before) : undefined
}

/** Creates a group of these projects. When a step fails, a group left without projects is deleted again. */
export async function createGroup(link: OrcaLink, name: string, color: string | null, projectIds: readonly string[]): Promise<{ groupId: string; warning?: string }> {
  const { group } = await change(link, 'projectGroup.create', { name })
  const groupId = isRaw(group) ? group.id : undefined
  if (typeof groupId !== 'string') throw new Error('Orca did not say which group it created')
  const warnings = []
  try {
    if (color) await updateGroup(link, groupId, { color })
    for (const projectId of projectIds) warnings.push(await moveToGroup(link, projectId, groupId))
  } catch (error) {
    const left = await deleteEmptied(link, groupId)
    // With a project moved in, the group is not empty and the panel draws it; a group that project emptied may be left instead.
    const told = warnings.length === 0 ? left : warnings.find(Boolean)
    throw told ? new Error(`${(error as Error).message} (${told})`) : error
  }
  const warning = warnings.find(Boolean)
  return { groupId, ...(warning ? { warning } : {}) }
}

export async function updateGroup(link: OrcaLink, groupId: string, updates: { name?: string; color?: string | null }): Promise<void> {
  const { group } = await change(link, 'projectGroup.update', { groupId, updates })
  // What Orca answers for an id it does not have.
  if (group === null) throw new Error(NO_GROUP)
}

/** The ids of the group and of all groups under it: what Orca deletes with it. */
function withGroupsUnder(groups: readonly Raw[], groupId: string): Set<unknown> {
  const found = new Set<unknown>([groupId])
  // The loop also visits what is added on the way, each id once, so a loop in the parents ends.
  for (const above of found) for (const { id, parentGroupId } of groups) if (parentGroupId === above) found.add(id)
  return found
}

/**
 * Deletes the group and with it, as Orca does, the groups under it; Orca leaves all their projects without a group. One call, so a refusal changes nothing.
 * Refused when a group under it is not in `inside`, the ones the person was asked about. `hideProjects` first gets the group's own projects when it is `hidden`.
 */
export async function ungroupProjects(link: OrcaLink, groupId: string, inside: readonly string[], hidden: boolean, hideProjects: (projectIds: string[]) => Promise<void>): Promise<void> {
  const [groups, repos, folders] = await Promise.all([listGroups(link), listRepos(link), listFolderWorkspaces(link)])
  const gone = withGroupsUnder(groups, groupId)
  if (folders.some(({ projectGroupId }) => gone.has(projectGroupId))) throw new Error('The group or a group in it has folder workspaces, which Orca would delete or change with it. Delete the group in Orca')
  const asked = new Set<unknown>([groupId, ...inside])
  if ([...gone].some((id) => !asked.has(id))) throw new Error('The group now has other groups in it, which Orca would delete with it. Try again')
  if (hidden) await hideProjects(repos.filter(({ projectGroupId }) => projectGroupId === groupId).map(({ id }) => String(id)))
  try {
    await change(link, 'projectGroup.delete', { groupId })
  } catch (error) {
    // It may be done all the same, as when time runs out.
    const left = await listGroups(link).catch(() => null)
    if (!left || left.some(({ id }) => id === groupId)) throw error
  }
}
