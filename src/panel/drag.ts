// Drags rows with the pointer: the press, the chip, autoscroll, what is drawn over the list, and the drop.
// What a drop does is decided in `drag-drop.ts`, what it saves in `drop-settings.ts`.
import type { ProjectTree, WorkspaceNode } from '../types'
import type { DisplayOptions } from './display'
import { dropBand, dropHint, dropLineDepth, dropLine, dropMovesNothing, dropOwnerIndex, lastRowUnder, resolveDropAction, sameDrop, type DragSection, type DragSource, type DrawnDrop, type DropTargetInfo } from './drag-drop'
import { dropSettings, type Arrangement } from './drop-settings'
import { GROUP_GONE, groupIdFromKey, hiddenGroupOf } from './groups'
import { icon } from './icons'
import { rowLayout } from './layout'
import type { Row } from './rows'

/** The frame of `Favorites` or `Hidden`, shown empty during a drag that can end there. */
type SectionFrame = { element: HTMLElement; count: HTMLElement; chevron: HTMLElement; status?: HTMLElement; list: HTMLElement }

/** What dragging needs from the panel. */
export type RowDragPanel = {
  /** The scrolling list that holds the three sections. */
  scrollEl: HTMLElement
  projectsSectionEl: HTMLElement
  favorites: SectionFrame
  hidden: SectionFrame
  /** The rows on screen, in the order of their elements. */
  rows: () => readonly Row[]
  state: () => Pick<Arrangement, 'hidden' | 'groups'> & { tree: ProjectTree | null }
  render: (scrollToSelected: boolean) => void
  /** Ends the selection of several workspaces: a drag moves only the pressed row. */
  clearChosen: () => void
  save: (patch: (now: Arrangement & { display: Pick<DisplayOptions, 'group'> }) => Partial<Arrangement>) => void
  /** Asks for the name of a new group of `target` and the dragged project. */
  newGroup: (target: WorkspaceNode, x: number, y: number, draggedKey: string) => void
  /** Shows why a drop did nothing. */
  tell: (reason: string) => void
}

export type RowDrag = {
  /** Whether a drag is on. */
  active: () => boolean
  /** Whether a drag is on, for a render: if so, the render runs when the drag ends. */
  defersRender: (scrollToSelected: boolean) => boolean
  /** Whether the rows on screen are older than the state, or may get so: a drag is on, or its put-off render has not run yet. */
  holdsRows: () => boolean
  /** Forgets a press that has not become a drag. */
  cancelPress: () => void
}

type DragState = DragSource & { revealedFavorites: boolean; revealedHidden: boolean }
type PendingDrop = DrawnDrop & { rowEl: HTMLElement | null }

// Rows drag on pointer events, not HTML5 drag-and-drop: in Orca's <webview> guest the native drag image lags the cursor under load.
const DRAG_THRESHOLD = 4
const AUTOSCROLL_EDGE = 24

export function rowDrag(panel: RowDragPanel): RowDrag {
  const { scrollEl, projectsSectionEl } = panel
  const { element: favSectionEl, count: favCount, chevron: favChevron, list: favListEl } = panel.favorites
  const { element: hiddenSectionEl, count: hiddenCount, chevron: hiddenChevron, status: hiddenStatusEl, list: hiddenListEl } = panel.hidden

  let dragState: DragState | null = null
  let pendingDrop: PendingDrop | null = null
  let renderDeferred = false
  let deferredScrollToSelected = false
  let pressed: { rowEl: HTMLElement; pointerId: number; x: number; y: number } | null = null
  let dragChip: HTMLElement | null = null
  let lastPointer = { x: 0, y: 0 }
  let autoscrollFrame = 0

  function clearDropIndicator(): void {
    pendingDrop?.rowEl?.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-hinted')
    pendingDrop?.rowEl?.querySelector('.drop-hint')?.remove()
    pendingDrop?.rowEl?.style.removeProperty('--drop-line-left')
    favSectionEl.classList.remove('drop-target')
    hiddenSectionEl.classList.remove('drop-target')
    projectsSectionEl.classList.remove('drop-remove')
    pendingDrop = null
  }

  function clearDrag(flush = true): void {
    clearDropIndicator()
    for (const el of scrollEl.querySelectorAll('.row.dragging')) el.classList.remove('dragging')
    dragChip?.remove()
    dragChip = null
    document.body.classList.remove('row-dragging')
    cancelAnimationFrame(autoscrollFrame)
    if (dragState?.revealedFavorites) {
      favSectionEl.classList.remove('drop-reveal')
      favSectionEl.hidden = true
    }
    if (dragState?.revealedHidden) {
      hiddenSectionEl.classList.remove('drop-reveal')
      hiddenSectionEl.hidden = true
    }
    dragState = null
    if (flush && renderDeferred) {
      const scroll = deferredScrollToSelected
      renderDeferred = false
      deferredScrollToSelected = false
      panel.render(scroll)
    }
  }

  scrollEl.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.ctrlKey || dragState) return
    // A row's own buttons keep their click even if the pointer shakes.
    if (event.target instanceof Element && event.target.closest('button')) return
    const rowEl = event.target instanceof Element ? event.target.closest<HTMLElement>('.row[data-draggable="true"]') : null
    if (rowEl) pressed = { rowEl, pointerId: event.pointerId, x: event.clientX, y: event.clientY }
  })

  scrollEl.addEventListener('pointermove', (event) => {
    lastPointer = { x: event.clientX, y: event.clientY }
    // A release outside the panel sends no pointerup here; a move without the button ends the press or the drag.
    const buttonUp = (event.buttons & 1) === 0
    if (pressed && !dragState && event.pointerId === pressed.pointerId) {
      if (buttonUp) {
        pressed = null
        return
      }
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_THRESHOLD) return
      const rowEl = pressed.rowEl
      pressed = null
      try {
        scrollEl.setPointerCapture(event.pointerId)
      } catch {
        return
      }
      if (!startDrag(rowEl)) {
        scrollEl.releasePointerCapture(event.pointerId)
        return
      }
      autoscrollFrame = requestAnimationFrame(autoscroll)
    }
    if (!dragState) return
    if (buttonUp) {
      clearDrag()
      return
    }
    if (dragChip) dragChip.style.transform = `translate(${event.clientX - 12}px, ${event.clientY - dragChip.offsetHeight / 2}px)`
    dragOver(event.clientX, event.clientY)
  })

  scrollEl.addEventListener('pointerup', (event) => {
    pressed = null
    if (!dragState) return
    swallowNextClick()
    drop(event.clientX, event.clientY)
  })

  scrollEl.addEventListener('pointercancel', () => {
    pressed = null
    clearDrag()
  })

  // pointerup runs before capture is lost, so a drop has already cleared dragState here.
  scrollEl.addEventListener('lostpointercapture', () => {
    if (dragState) clearDrag()
  })

  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, () => (pressed = null))
  // Capture runs before the list's own pointerdown, so a stale press never outlives a new one.
  window.addEventListener('pointerdown', () => (pressed = null), true)

  // The wheel moves rows under a resting pointer; keep the drop target in step.
  scrollEl.addEventListener('scroll', () => {
    if (dragState) dragOver(lastPointer.x, lastPointer.y)
  })

  window.addEventListener('blur', () => {
    pressed = null
    if (dragState) clearDrag()
  })

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dragState) clearDrag()
  })

  /** The click that follows a drop must not open the dragged row. */
  function swallowNextClick(): void {
    const swallow = (event: Event): void => event.stopPropagation()
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
  }

  /** Native drag scrolled the list near its edges; keep that while the pointer rests there. */
  function autoscroll(): void {
    if (!dragState) return
    const rect = scrollEl.getBoundingClientRect()
    const step =
      lastPointer.x < rect.left || lastPointer.x > rect.right
        ? 0
        : lastPointer.y < rect.top + AUTOSCROLL_EDGE
          ? -8
          : lastPointer.y > rect.bottom - AUTOSCROLL_EDGE
            ? 8
            : 0
    if (step !== 0) scrollEl.scrollTop += step
    autoscrollFrame = requestAnimationFrame(autoscroll)
  }

  function startDrag(rowEl: HTMLElement): boolean {
    // The tree may have re-rendered between the press and the move.
    if (!rowEl.isConnected) return false
    const key = rowEl?.dataset.key
    const section = rowEl?.dataset.dragSection as DragSection | undefined
    if (!key || (section !== 'favorites' && section !== 'projects' && section !== 'hidden')) return false
    // Before the drag is on, since that puts off drawing.
    panel.clearChosen()
    const isProject = rowEl.dataset.dragProject === 'true'
    const isGroup = rowEl.dataset.dragGroup === 'true'
    const canFavorite = rowEl.dataset.canFavorite === 'true'
    const revealedFavorites = section === 'projects' && (isProject || isGroup) && canFavorite && Boolean(favSectionEl.hidden)
    if (revealedFavorites) {
      favSectionEl.hidden = false
      favSectionEl.classList.add('drop-reveal')
      favCount.textContent = '0'
      favChevron.replaceChildren(icon('chevron'))
      favListEl.hidden = true
    }
    const revealedHidden = section !== 'hidden' && (isProject || isGroup) && Boolean(hiddenSectionEl.hidden)
    if (revealedHidden) {
      hiddenSectionEl.hidden = false
      hiddenSectionEl.classList.add('drop-reveal')
      hiddenCount.textContent = '0'
      hiddenChevron.replaceChildren(icon('chevron'))
      hiddenStatusEl?.replaceChildren()
      hiddenListEl.hidden = true
    }
    dragState = {
      key,
      container: rowEl.dataset.container ?? '',
      section,
      isProject,
      isGroup,
      canReorder: rowEl.dataset.canReorder === 'true',
      canFavorite,
      revealedFavorites,
      revealedHidden
    }
    const chip = document.createElement('div')
    chip.className = 'drag-chip'
    const glyph = rowEl.querySelector('.glyph')?.cloneNode(true)
    const label = rowEl.querySelector('.label')?.cloneNode(true)
    if (glyph) chip.appendChild(glyph)
    if (label) chip.appendChild(label)
    document.body.appendChild(chip)
    dragChip = chip
    document.body.classList.add('row-dragging')
    // What is open under the row moves with it, so the whole block fades; the row alone would leave its card half faded.
    const rows = panel.rows()
    const rowEls = scrollEl.getElementsByClassName('row')
    const from = rows.findIndex(({ node }) => node.key === key)
    for (let i = from; from !== -1 && i <= lastRowUnder(from, rows); i++) rowEls[i].classList.add('dragging')
    return true
  }

  function dragOver(clientX: number, clientY: number): void {
    if (!dragState) return
    const target = document.elementFromPoint(clientX, clientY)
    if (!target || !scrollEl.contains(target)) {
      clearDropIndicator()
      return
    }
    const zone =
      favSectionEl.contains(target)
        ? 'favorites'
        : hiddenSectionEl.contains(target)
          ? 'hidden'
          : 'outside-favorites'
    const hoveredEl = target.closest<HTMLElement>('.row')
    // `rows` and the row elements run in the same order; drawing waits for the end of the drag.
    const rows = panel.rows()
    const rowEls = scrollEl.getElementsByClassName('row') as HTMLCollectionOf<HTMLElement>
    const rowIndex = hoveredEl?.dataset.key ? dropOwnerIndex(dragState, hoveredEl.dataset.key, rows) : -1
    const rowEl = rowIndex === -1 ? null : rowEls[rowIndex]
    const rowKey = rowEl?.dataset.key
    let targetRow: DropTargetInfo['row']
    if (rowEl && rowKey) {
      const rect = rowEl.getBoundingClientRect()
      const isGroup = rowEl.dataset.userGroup === 'true'
      const isProject = rowEl.dataset.dragProject === 'true'
      const expanded = rowEl.getAttribute('aria-expanded') === 'true'
      // Inside what is open under the row, the only place left is after it.
      const band = rowEl === hoveredEl ? dropBand(clientY - rect.top, rect.height) : 'after'
      const inBottomQuarter = band === 'after'
      const inMiddleBand = band === 'middle'
      const intoGroup =
        dragState.isProject &&
        isGroup &&
        rowKey !== dragState.container &&
        // Favorites is always ordered by hand, so its edge bands insert around the group whatever Sort by says.
        ((zone === 'favorites' ? rowEl.dataset.canReorder === 'true' : dragState.canReorder)
          ? inMiddleBand
          : !(expanded && inBottomQuarter))
      targetRow = {
        key: rowKey,
        container: rowEl.dataset.container ?? '',
        canReorder: rowEl.dataset.canReorder === 'true',
        position: clientY < rect.top + rect.height / 2 ? 'before' : 'after',
        isProject,
        isGroup,
        expanded,
        intoGroup,
        inMiddleBand
      }
    }
    const action = resolveDropAction(dragState, { zone, row: targetRow })
    if (action.kind === 'none' || dropMovesNothing(action, dragState.key, rows)) {
      clearDropIndicator()
      return
    }
    if ((action.kind === 'add-to-group' && !action.position) || action.kind === 'create-group') {
      if (
        pendingDrop?.action.kind === action.kind &&
        (action.kind === 'create-group' || !('position' in pendingDrop.action && pendingDrop.action.position)) &&
        pendingDrop.rowEl === rowEl
      ) {
        return
      }
      clearDropIndicator()
      rowEl?.classList.add('drop-into')
      const hintText = dropHint(action)
      if (rowEl && hintText) {
        rowEl.classList.add('drop-hinted')
        const hint = document.createElement('span')
        hint.className = 'drop-hint'
        hint.append(icon('add'), hintText)
        rowEl.appendChild(hint)
      }
      pendingDrop = { action, rowEl }
      return
    }
    if (
      action.kind === 'reorder-favorites' ||
      action.kind === 'reorder-projects' ||
      (action.kind === 'add-favorite' && action.position) ||
      (action.kind === 'add-to-group' && action.position) ||
      (action.kind === 'remove-from-group' && action.position)
    ) {
      const line = rowIndex === -1 ? null : dropLine(action, action.position ?? 'after', rowIndex, dragState.key, rows)
      const lineEl = line && rowEls[line.index]
      const drop = { action, side: line?.side, rowEl: lineEl }
      if (pendingDrop && pendingDrop.rowEl === lineEl && sameDrop(pendingDrop, drop)) return
      const lineDepth = dropLineDepth(action, rows)
      clearDropIndicator()
      if (lineDepth !== null) {
        lineEl?.style.setProperty('--drop-line-left', `${rowLayout(lineDepth).pad}px`)
      }
      lineEl?.classList.add(`drop-${line?.side}`)
      pendingDrop = drop
      return
    }
    if (action.kind === 'add-favorite') {
      if (pendingDrop?.action.kind === 'add-favorite' && !pendingDrop.action.position) return
      clearDropIndicator()
      favSectionEl.classList.add('drop-target')
      pendingDrop = { action, rowEl: null }
      return
    }
    if (action.kind === 'hide-project') {
      if (pendingDrop?.action.kind === 'hide-project') return
      clearDropIndicator()
      hiddenSectionEl.classList.add('drop-target')
      pendingDrop = { action, rowEl: null }
      return
    }
    if (pendingDrop?.action.kind === action.kind && pendingDrop.rowEl === null) return
    clearDropIndicator()
    projectsSectionEl.classList.add('drop-remove')
    pendingDrop = { action, rowEl: null }
  }

  function drop(clientX: number, clientY: number): void {
    if (!dragState) return
    const activeDrag = dragState
    const activeAction = pendingDrop?.action ?? null
    // Deleted in Orca during the drag, which keeps its row: nothing would be asked, and the project would still leave Favorites.
    const groupGone = activeAction?.kind === 'add-to-group' && !panel.state().groups.some(({ id }) => id === groupIdFromKey(activeAction.groupKey))
    clearDrag(!activeAction || activeAction.kind === 'none' || groupGone)
    if (groupGone) return panel.tell(GROUP_GONE)
    if (!activeAction || activeAction.kind === 'none') return
    const rows = panel.rows()
    if (activeAction.kind === 'create-group') {
      const targetRow = rows.find(({ node }) => node.key === activeAction.targetKey)
      if (targetRow && targetRow.node.kind === 'workspace') {
        panel.newGroup(targetRow.node, clientX, clientY, activeAction.draggedKey)
      }
      return
    }
    const { key, container, canReorder } = activeDrag
    const { tree, hidden, groups } = panel.state()
    const dragged = { container, canReorder, nodes: tree?.nodes ?? [], hiddenGroup: hiddenGroupOf(hidden, groups, key) }
    panel.save((now) => dropSettings(now, activeAction, dragged, rows))
  }

  return {
    active: () => dragState !== null,
    defersRender: (scrollToSelected) => {
      renderDeferred = dragState !== null
      deferredScrollToSelected = renderDeferred && (deferredScrollToSelected || scrollToSelected)
      return renderDeferred
    },
    holdsRows: () => dragState !== null || renderDeferred,
    cancelPress: () => {
      pressed = null
    }
  }
}
