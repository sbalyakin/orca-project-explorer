import { GEIST_URL } from './font-data'

// Styled only from Orca's `--orca-*` theme variables, so a theme change needs no reload.
// Orca's own font (Geist) is bundled: the host does not pass `--font-sans` to panels.
export const CSS = `
@font-face { font-family: 'Geist'; src: url('${GEIST_URL}') format('woff2'); font-weight: 100 900; font-display: block; }
/* --panel-bg and --panel-accent come from index.html. */
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  display: flex; flex-direction: column;
  background: var(--panel-bg); color: var(--orca-foreground);
  font: 12px/1.4 var(--orca-font-sans, 'Geist', -apple-system, BlinkMacSystemFont, sans-serif); user-select: none; overflow: hidden;
  letter-spacing: 0.01em; -webkit-font-smoothing: antialiased; /* as Orca's body */
}
.toolbar { display: flex; gap: 4px; align-items: center; padding: 8px 8px 6px; }
/* Mirrors Orca's sidebar Search button: bg foreground/5, px-2 py-1.5, 13px medium, rounded-md (0.8 radius), icon 16px at foreground/30. */
.search-box {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 6px 8px;
  background: color-mix(in srgb, var(--orca-foreground) 5%, transparent); border-radius: calc(var(--orca-radius) * 0.8);
  transition: background-color .15s;
}
.search-box:hover { background: color-mix(in srgb, var(--orca-foreground) 8%, transparent); }
.search-box:focus-within { box-shadow: inset 0 0 0 1px var(--orca-ring); }
.search-clear {
  display: grid; place-items: center; flex: none; width: 16px; height: 16px; margin: -2px -2px -2px 0; padding: 0;
  color: var(--orca-muted-foreground); background: none; border: 0; border-radius: 4px; cursor: pointer;
}
.search-clear:hover { color: var(--orca-foreground); background: color-mix(in srgb, var(--orca-foreground) 8%, transparent); }
.search-box .search-clear svg { width: 12px; height: 12px; color: inherit; }
.search-box svg { width: 16px; height: 16px; flex: none; color: color-mix(in srgb, var(--orca-foreground) 30%, transparent); }
.search {
  flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: none; appearance: none;
  font-family: inherit; font-size: 13px; font-weight: 500; line-height: 1.25rem; letter-spacing: -0.025em;
  color: var(--orca-foreground);
}
.search::placeholder { color: color-mix(in srgb, var(--orca-foreground) 60%, transparent); opacity: 1; }
.search::-webkit-search-cancel-button { display: none; }
.tool {
  display: grid; place-items: center; width: 26px; height: 26px; padding: 0; flex: none;
  color: var(--orca-muted-foreground); background: none; border: 0; border-radius: var(--orca-radius); cursor: pointer;
}
.tool:hover { background: var(--panel-accent); color: var(--orca-accent-foreground); }
.tool svg { width: 15px; height: 15px; }
.header { display: flex; align-items: center; gap: 2px; padding: 2px 8px 2px 12px; min-height: 30px; }
/* Matches Orca's SidebarHeader: text-xs font-semibold text-muted-foreground/80. */
.header-title { color: color-mix(in oklab, var(--orca-muted-foreground) 80%, transparent); font-size: 12px; font-weight: 600; line-height: 16px; }
.header-fold { margin-left: 4px; opacity: 0; transition: opacity .12s; }
.header:hover .header-fold, .header-fold:focus-visible { opacity: 1; }
.header-settings { opacity: 0; transition: opacity .12s; }
.header:hover .header-settings, .header-settings:focus-visible { opacity: 1; }
.header-actions { display: flex; gap: 2px; margin-left: auto; }
.scroll { flex: 1; overflow: auto; }
.projects-section { border-radius: 8px; }
.fav-section, .hidden-section { padding-bottom: 6px; border-radius: 8px; }
.fav-section.drop-reveal, .hidden-section.drop-reveal { margin: 2px 4px 4px; border: 1px dashed color-mix(in srgb, var(--orca-border) 75%, transparent); }
.fav-section.drop-target, .hidden-section.drop-target, .projects-section.drop-remove {
  background: color-mix(in srgb, var(--orca-ring) 12%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--orca-ring) 55%, transparent);
}
.fav-header, .hidden-header { gap: 5px; cursor: pointer; }
.fav-header .section-count, .hidden-header .section-count { font-size: 11px; }
.hidden-status { display: inline-flex; align-items: center; justify-content: center; margin-left: auto; width: 14px; height: 14px; }
.hidden-status:empty { display: none; }
.fav-tree, .hidden-tree { padding: 2px 0 0; }
.tree { padding: 2px 0 12px; outline: none; }
.tree[data-density="compact"] { --row-height: 24px; }
.tree[data-density="comfort"] { --row-height: 28px; }
.tree[data-density="spacious"] { --row-height: 32px; }
.message { padding: 16px 12px; color: var(--orca-muted-foreground); }
.message.error { color: var(--orca-destructive); }
.settings-retry { margin: 0 12px; }
/* Rows are cards as in Orca's sidebar: 4px side margin, rounded-lg. GUTTER in layout.ts and this padding allow for the margin. */
.row {
  position: relative; display: flex; align-items: center; gap: 4px; height: var(--row-height); margin: 0 4px; padding-right: 4px;
  border-radius: 8px; cursor: pointer; white-space: nowrap;
}
/* Two states that must not look alike: hover (as Orca's sidebar rows) and the open workspace. */
.row { --hover-tint: color-mix(in srgb, var(--panel-accent) 55%, transparent); }
html.dark .row { --hover-tint: color-mix(in srgb, var(--orca-foreground) 3.5%, transparent); }
.row:hover, .row.menu-target { background: var(--hover-tint); }
.row.dragging { opacity: 0.4; }
.drag-chip {
  position: fixed; top: 0; left: 0; z-index: 1000; will-change: transform; display: inline-flex; align-items: center; gap: 6px;
  width: fit-content; max-width: 220px; padding: 4px 8px; border-radius: var(--orca-radius);
  background: var(--orca-popover); color: var(--orca-popover-foreground); border: 1px solid var(--orca-border);
  font: inherit; font-size: 13px; font-weight: 500; line-height: 16px; white-space: nowrap;
  pointer-events: none; transform: translateZ(0);
}
body.row-dragging, body.row-dragging * { cursor: grabbing !important; }
.row.drop-before::before, .row:not(.tab).drop-after::after, .row.tab.drop-after .tab-panel::after {
  content: ''; position: absolute; left: var(--drop-line-left, var(--row-pad, 8px)); right: 8px; height: 2px; border-radius: 1px;
  background: var(--orca-ring); pointer-events: none; z-index: 2;
}
.row.drop-before::before { top: -1px; }
.row:not(.tab).drop-after::after { bottom: -1px; }
/* Clear of the open workspace's border, above or below the line, and in the middle of the gap under tabs. */
.row.current.drop-before::before, .row.tab + .row.drop-before::before { top: -3px; }
.row.current:not(.tab) + .row.drop-before::before { top: 1px; }
.row.current.drop-after::after { bottom: -3px; }
.row:not(.tab).drop-after:has(+ .row.current)::after { bottom: 1px; }
/* Under the last tab the line lies in the gap below the block, clear of the open workspace's card. A tab's own ::after is the line along the tabs. */
.row.tab.drop-after .tab-panel::after { bottom: -4px; }
/* While dragging, that gap still counts as the last tab, or the line would go out under the pointer. */
body.row-dragging .row.tab:not(:has(+ .row.tab)) .tab-panel::before { content: ''; position: absolute; inset: 0 0 -5px; }
.row.drop-into { outline: 1.5px solid var(--orca-ring); background: color-mix(in srgb, var(--orca-ring) 10%, transparent); }
.row.drop-hinted :is(.age, .status, .slot, .cache), .row:has(.age, .status).drop-hinted:is(:hover, .menu-target) .slot { display: none; }
.drop-hint {
  display: inline-flex; align-items: center; gap: 3px; flex: none; margin: 0 8px 0 4px; padding: 2px 6px;
  border-radius: var(--orca-radius); background: var(--orca-ring);
  font-size: 10px; line-height: 14px; font-weight: 500; color: var(--orca-primary-foreground); pointer-events: none;
}
.drop-hint svg { width: 12px; height: 12px; flex: none; }
/* The open workspace's card: Orca's wash (main.css, --worktree-sidebar-active; without the token derived from the text colour, as
   Orca does) in a 1px border of the theme's --worktree-sidebar-active-border. */
.row.current, .row.tab.in-current {
  --card-wash: var(--panel-active, color-mix(in srgb, var(--orca-foreground) 8%, transparent));
  --card-border: var(--panel-active-border, color-mix(in srgb, var(--orca-border) 40%, transparent));
  --card-shadow: 0 1px 2px color-mix(in srgb, var(--orca-foreground) 4%, transparent);
}
html.dark .row.current, html.dark .row.tab.in-current {
  --card-wash: var(--panel-active, color-mix(in srgb, var(--orca-foreground) 10%, transparent));
  --card-border: var(--panel-active-border, color-mix(in srgb, var(--orca-foreground) 18%, var(--orca-border)));
  --card-shadow: 0 1px 2px color-mix(in srgb, var(--orca-foreground) 3%, transparent);
}
.row.current { background: var(--card-wash); box-shadow: inset 0 0 0 1px var(--card-border), var(--card-shadow); }
/* With its tabs open the card takes them in: the row draws the top, each tab row (.tab-panel) its slice, the last one the bottom. */
.row.current:has(+ .row.tab), html.dark .row.current:has(+ .row.tab) { border-radius: 8px 8px 0 0; box-shadow: none; }
.row.current:has(+ .row.tab)::after {
  content: ''; position: absolute; inset: 0; border: 1px solid var(--card-border); border-bottom: 0;
  border-radius: inherit; pointer-events: none;
}
/* Orca's project header label (SectionHeader.tsx): text-[13px] font-semibold leading-4, in the sidebar foreground. */
.row.group { font-size: 13px; font-weight: 600; line-height: 16px; }
/* Orca's workspace card title (WorktreeTitleInlineRename): text-[13px] leading-5, normal weight, semibold while unread. */
.row.workspace .label { font-size: 13px; line-height: 20px; font-weight: 400; }
.row.workspace.unread .label, .row.tab.unread .label { font-weight: 600; }
.tip-tab .agent-icon { width: 14px; height: 14px; }
/* Vertical lines are borders, not 1px backgrounds: in a zoomed Orca a background comes out 2 or 3 device pixels wide by position. */
.guide { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px solid; pointer-events: none; }
/* Project colour: Stripe and Block. Both reach into the row's side margins: the stripe lies there, clear of the open workspace's card
   and of the selection ring, and the tint makes one block. The tint is under the row's own background, so hover and the card stay
   on top; .tree is the layer it cannot fall through. */
.tree { isolation: isolate; }
.project-stripe, .project-block { position: absolute; top: 0; bottom: 0; left: -4px; pointer-events: none; }
.project-stripe { width: 3px; }
.project-block { z-index: -3; right: -4px; opacity: .1; }
/* The light accent can be of the tint's own shade, and hover would not show: here it always darkens. */
html:not(.dark) .row:has(> .project-block) { --hover-tint: color-mix(in srgb, var(--orca-foreground) 5%, transparent); }
/* A workspace's tabs: smaller, dimmer rows a little right of its icon, with air below the group, none above: it would move the
   workspace's row when its tabs fold. Only the open
   workspace's tabs have a background, its card. */
.row.tab { height: calc(var(--row-height) - 8px); isolation: isolate; }
.row.tab, html.dark .row.tab { background: none; border-radius: 0; }
.row.tab .label { font-size: 11px; line-height: 16px; color: color-mix(in srgb, var(--orca-foreground) 75%, transparent); }
html.dark .row.tab .label { color: color-mix(in srgb, var(--orca-foreground) 65%, transparent); }
.row.tab:is(.current-tab, :hover, .menu-target) .label, html.dark .row.tab:is(.current-tab, :hover, .menu-target) .label { color: var(--orca-foreground); }
.row.tab .tab-panel + * { margin-left: 14px; } /* the icon, or what stands first without it */
.row.tab .glyph svg, .row.tab .glyph .agent-icon { width: 12px; height: 12px; }
.favicon { object-fit: contain; border-radius: 2px; }
/* Tailwind's blue-500 in both themes, as Orca's globe. */
.browser-globe { color: oklch(62.3% 0.214 259.815); }
/* Orca's --git-decoration-* colours. */
.row.git-M { --git: #895503; }
.row.git-A { --git: #587c0c; }
.row.git-D { --git: #ad0707; }
.row.git-U { --git: #007100; }
.row.git-R, .row.git-C { --git: #007acc; }
html.dark .row.git-M { --git: #e2c08d; }
html.dark .row.git-A { --git: #81b88b; }
html.dark .row.git-D { --git: #c74e39; }
html.dark .row.git-U, html.dark .row.git-R, html.dark .row.git-C { --git: #73c991; }
.row.tab[class*='git-'] .label, html.dark .row.tab[class*='git-'] .label { color: var(--git); }
.git-mark { flex: none; margin-left: 4px; font-size: 10px; font-weight: 600; color: var(--git); }
/* A pinned tab's pin and a forked chat's GitFork, as on Orca's tabs. */
.tab-mark { flex: none; width: 12px; height: 12px; color: var(--orca-muted-foreground); }
.row.tab .tab-close { height: 16px; }
.row.tab .tab-close:hover { background: none; }
.row:not(.tab) + .row.tab { margin-top: 2px; }
.row:not(.tab) + .row.tab > :is(.guide, .project-stripe, .project-block) { top: -2px; }
.row.tab:not(:has(+ .row.tab)) { margin-bottom: 9px; }
.row.tab:not(:has(+ .row.tab)) > :is(.guide, .project-stripe, .project-block) { bottom: -9px; }
/* The slices of the card reach over those margins, or it would show gaps and lose the pointer in them. */
.tab-panel { position: absolute; z-index: -2; inset: 0; }
.row.tab.in-current .tab-panel { background: var(--card-wash); border: solid var(--card-border); border-width: 0 1px; }
.row:not(.tab) + .row.tab .tab-panel { top: -2px; }
.row.tab:not(:has(+ .row.tab)) .tab-panel { bottom: -5px; border-radius: 0 0 8px 8px; }
.row.tab.in-current:not(:has(+ .row.tab)) .tab-panel { border-bottom-width: 1px; }
/* A line from under the workspace's icon along its tabs, to show whose they are. On the row, not in .tab-panel: the card's border
   there shifts the line by a part of a pixel when Orca is zoomed, and it comes out in another thickness. */
.row.tab::after {
  content: ''; position: absolute; z-index: -1; top: 0; bottom: 0; left: calc(var(--row-pad) + 8px); width: 0;
  border-left: 1px solid color-mix(in srgb, var(--orca-foreground) 10%, transparent); pointer-events: none;
}
/* Its ends reach a little past the first and the last tab. */
.row:not(.tab) + .row.tab::after { top: -2px; }
.row.tab:not(:has(+ .row.tab))::after { bottom: -2px; }
/* A tab's colour from Orca: a flag on that line, lower than the row, so neighbours stay apart. */
.tab-flag {
  position: absolute; top: 3px; bottom: 3px; left: calc(var(--row-pad) + 8px); width: 4px;
  border-radius: 0 3px 3px 0; pointer-events: none;
}
/* The open workspace's active tab is filled from that line to the card's border, in the theme's active colour: where you are.
   A tab under the pointer has the same fill in the theme's hover colour, a step
   stronger: the plain colour is lost on the group's light and on the card. A thick stretch of the line read as a scrollbar's thumb on its track. */
.row.tab:is(.current-tab, :hover, .menu-target)::before {
  content: ''; position: absolute; z-index: -1; inset: 0 0 0 calc(var(--row-pad) + 8px);
  background: color-mix(in srgb, var(--orca-foreground) 6%, var(--panel-accent)); pointer-events: none;
}
/* On the tint of Block that opaque fill can come out in the shade around it: there the fill is a wash over what is below. */
.row.tab:has(> .project-block):is(:hover, .menu-target):not(.current-tab)::before { background: color-mix(in srgb, var(--orca-foreground) 6%, transparent); }
.row.tab.in-current::before { right: 1px; }
.row.tab.current-tab::before { background: color-mix(in srgb, var(--panel-active-border, var(--orca-ring)) 10%, transparent); }
.row.tab.current-tab:is(:hover, .menu-target)::before { background: color-mix(in srgb, var(--panel-active-border, var(--orca-ring)) 15%, transparent); }
/* Another workspace's row or tab under the pointer lights the whole group, in the shape of the open workspace's card. */
.row:not(.tab):has(+ .row.tab) { border-radius: 8px 8px 0 0; }
.row.lit:not(.tab, .current), .row.tab.lit:not(.in-current) .tab-panel { background: var(--hover-tint); } /* lightGroups in view.ts */
/* Selected for the menu of several: a light blue wash and a blue ring, so it is not taken for the open workspace's card, whose ring is grey
   or the theme's. An image, as the hover and that card set the colour. Tailwind's blue-500 and blue-400, as
   the unread dot. */
.row.chosen:not(.tab), .row.tab.in-chosen { --chosen-color: oklch(62.3% 0.214 259.815); --chosen-strength: 10%; }
html.dark .row.chosen:not(.tab), html.dark .row.tab.in-chosen { --chosen-color: oklch(70.7% 0.165 254.624); --chosen-strength: 12%; }
.row.chosen:not(.tab), .row.tab.in-chosen { --chosen-wash: linear-gradient(color-mix(in srgb, var(--chosen-color) var(--chosen-strength), transparent) 0 0); }
/* A layer as large as the open workspace's card. */
.row.chosen:not(.tab) { isolation: isolate; }
.row.row.chosen:not(.tab)::after {
  content: ''; position: absolute; z-index: -1; inset: 0; border: 1px solid var(--chosen-color); border-radius: inherit;
  background-image: var(--chosen-wash); pointer-events: none;
}
/* With its tabs open the ring takes them in, in slices as the card does. */
.row.row.chosen:not(.tab):has(+ .row.tab)::after { border-bottom: 0; }
/* Rows touch: under a selected row or the open one the ring starts lower, or two rings would make one thick line. */
.row.row:is(.chosen, .current):not(.tab) + .row.chosen:not(.tab)::after { top: 2px; }
.row.row.chosen:not(.tab):has(+ .row.current:not(.tab, .chosen))::after { bottom: 2px; }
/* The doubled class outranks the group's light, whose shorthand would drop the wash. */
.row.row.tab.in-chosen .tab-panel { background-image: var(--chosen-wash); border: solid var(--chosen-color); border-width: 0 1px; }
.row.row.tab.in-chosen:not(:has(+ .row.tab)) .tab-panel { border-bottom-width: 1px; }
.row.row.tab.in-chosen::before { right: 1px; }
/* The open workspace, selected, has no blue wash: its card's fill, made brighter with the card's border colour, as a theme's own wash can
   be hard to see. The fill moves into the inset layer and the card's own ring goes: it showed 1px outside the blue one. */
.row.row.current.chosen:not(.tab), .row.row.tab.in-current.in-chosen {
  --open-tint: linear-gradient(color-mix(in srgb, var(--panel-active-border, var(--orca-ring)) 8%, transparent) 0 0);
}
.row.row.current.chosen:not(.tab) { box-shadow: none; background-color: transparent; }
.row.row.current.chosen:not(.tab)::after { background: var(--open-tint), var(--card-wash); }
.row.row.tab.in-current.in-chosen .tab-panel { background-image: var(--open-tint); }
.guide.visible { border-color: color-mix(in srgb, var(--orca-foreground) 22%, transparent); }
.guide.subtle { border-color: color-mix(in srgb, var(--orca-foreground) 8%, transparent); }
.twistie, .glyph { display: grid; place-items: center; flex: none; width: 16px; height: 16px; }
.twistie { color: var(--orca-muted-foreground); }
.twistie svg { width: 12px; height: 12px; transition: transform .1s; }
.twistie.open svg { transform: rotate(90deg); }
.glyph { color: var(--orca-muted-foreground); }
.glyph svg { width: 15px; height: 15px; }
.row.group .glyph { color: #737373; } /* Orca's default project badge colour (DEFAULT_REPO_BADGE_COLOR) */
/* A coloured user group's name: Orca's soft-mark foreground shade per theme, set inline by view.ts (group-color.ts). */
.label.group-colored { color: color-mix(in srgb, var(--group-name-light) 55%, var(--orca-foreground)); }
html.dark .label.group-colored { color: color-mix(in srgb, var(--group-name-dark) 55%, var(--orca-foreground)); }
/* A project's name with Project colour: Name, in the same shades of the project's own colour. */
.project-colored { color: color-mix(in srgb, var(--project-name-light) 55%, var(--orca-foreground)); }
html.dark .project-colored { color: color-mix(in srgb, var(--project-name-dark) 55%, var(--orca-foreground)); }
.project-badge { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 16px; height: 16px; border-radius: 4px; overflow: hidden; }
.project-badge .project-icon { width: 14px; height: 14px; }
.project-badge .project-image { width: 100%; height: 100%; object-fit: contain; }
.project-badge .project-emoji { font-size: 11px; line-height: 1; }
.project-badge.project-letters { font-weight: 600; line-height: 1; border-radius: 22%; background: var(--mark-bg-light); color: var(--mark-fg-light); }
html.dark .project-badge.project-letters { background: var(--mark-bg-dark); color: var(--mark-fg-dark); }
.row-text { display: flex; align-items: baseline; gap: 4px; flex: 1; min-width: 0; }
.label { overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
.detail { overflow: hidden; text-overflow: ellipsis; flex: 1 1 0; min-width: 0; font-size: 10px; line-height: 14px; color: color-mix(in srgb, var(--orca-muted-foreground) 65%, transparent); }
.spacer { flex: 1; }
/* Orca's card time (WorktreeCardSlot): text-3xs (10px, checked against the user's screenshot 2026-11-19), min-w-[22px], right-aligned; colour as the text after the name (.detail); it ends 16px inside the card. */
.age { flex: none; min-width: 22px; margin: 0 12px 0 4px; text-align: right; font-size: 10px; line-height: 14px; font-variant-numeric: tabular-nums; color: color-mix(in srgb, var(--orca-muted-foreground) 65%, transparent); } /* same colour as .detail */
/* Orca's cache timer (CacheTimer): 10px mono; here only in the last minute (yellow) and once the cache is gone (red). */
.cache { display: flex; align-items: center; gap: 3px; flex: none; margin-left: 4px; font-family: var(--orca-font-mono, ui-monospace, monospace); font-size: 10px; line-height: 14px; font-variant-numeric: tabular-nums; }
.cache svg { width: 11px; height: 11px; }
.cache.hidden { display: none; }
.cache.soon { color: #b45309; }
html.dark .cache.soon { color: #fbbf24; }
.cache.expired { color: var(--orca-destructive); }
/* A tab's countdown hides its age and stands left of the age's column, which stays for the cross on hover. */
.row.tab:has(> .cache.soon) .tab-end > .age { display: none; }
/* With an age or a status the hover actions sit to its left instead of covering it, hidden until hovered so text reaches the right. */
.row:has(> .age, > .status) .slot { display: none; }
.row:has(> .age, > .status):hover .slot, .row:has(> .age, > .status).menu-target .slot { display: flex; }
/* A row's status mark, in the place of .age and on one centre with the marks of tab rows. */
.status { display: grid; place-items: center; flex: none; width: 14px; margin: 0 12px; }
/* The right end of a tab row, in the column of .age: its status mark or age, and on hover the cross in the same place. */
.tab-end { display: grid; place-items: center end; flex: none; min-width: 22px; margin: 0 12px 0 4px; }
.tab-end > * { grid-area: 1 / 1; margin: 0; }
.tab-end > .slot { margin-right: -3px; } /* the cross's own padding, so the glyph ends where the age does */
/* Marks of 6 to 12px sit in the middle of a box as wide as the cross's glyph (14px), so all share its centre. */
.tab-status { display: grid; place-items: center; width: 14px; }
.tab-end > .unsaved-dot { margin-right: 4px; }
:is(.status, .tab-status) .permission-mark { transform: none; }
.row:hover .tab-end:has(.tab-close) > :not(.slot), .row.menu-target .tab-end:has(.tab-close) > :not(.slot) { visibility: hidden; }
.slot { display: flex; align-items: center; gap: 2px; flex: none; }
/* Orca's --agent-question (orange-600, orange-500 in dark; not passed to plugins) on its MessageCircleQuestion glyph. */
.permission-mark { width: 12px; height: 12px; transform: translateX(2px); color: oklch(64.6% 0.222 41.116); }
/* Orca's CircleX on its "Failed" card badge (text-destructive). */
.failed-mark { width: 12px; height: 12px; color: var(--orca-destructive); }
/* Orca's Activity glyph for a monitoring agent, in --agent-working-text like the spinner (--spin below). */
.monitoring-mark { width: 12px; height: 12px; color: var(--spin); }
/* Grey, so that colour stays with the marks that ask for attention. */
.running-mark { width: 12px; height: 12px; color: color-mix(in srgb, var(--orca-muted-foreground) 75%, transparent); }
html.dark .permission-mark { color: oklch(70.5% 0.213 47.604); }
/* Orca's dot on a file tab with unsaved edits. */
.unsaved-dot { width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, var(--orca-foreground) 60%, transparent); }
.dot { width: 7px; height: 7px; border-radius: 50%; }
/* Orca's --unread (blue-500, blue-400 in dark) is not passed to plugins. */
.dot.unread { background: oklch(62.3% 0.214 259.815); }
html.dark .dot.unread { background: oklch(70.7% 0.165 254.624); }
/* Orca's AgentWorkingSpinner (1.4.300): a 25% track with a solid top arc, turning about once a second, in --agent-working-text
   (amber-700, yellow-400 in dark; not passed to plugins). Its sidebar size is 8px with a 1.5px border.
   It turns in 15 steps a second, on the same ticks as the name's wave: a smooth ring makes the wave cost 2.3 times more (docs/timing.md). */
.dot.working, .monitoring-mark { --spin: #b75000; }
html.dark .dot.working, html.dark .monitoring-mark { --spin: #fac800; }
.dot.working {
  box-sizing: border-box; width: 10px; height: 10px; background: none;
  border: 1.5px solid color-mix(in srgb, var(--spin) 25%, transparent); border-top-color: var(--spin);
  animation: spin 1.05s steps(16) infinite;
}
@keyframes spin { to { transform: rotate(1turn); } }
/* Frozen, the ring is closed so it still reads as a mark (as Orca does, #9515). */
@media (prefers-reduced-motion: reduce) { .dot.working { animation: none; border-color: var(--spin); } }
/* Air between status sections; the first one sits at the top as it did. */
.row.section:not(:first-child) { margin-top: 10px; }
.section-count { flex: none; color: var(--orca-muted-foreground); font-weight: 400; }
.worktrees-mark { display: grid; place-items: center; flex: none; color: var(--orca-muted-foreground); }
.worktrees-mark svg { width: 13px; height: 13px; }
/* The part of a workspace row that folds its tabs: all from the name's end to the time or the row's buttons, or the last 18px of a
   name that leaves no room. A clear layer over the text after the name, as high as the row; its chevron, 6px after the name, shows
   only while the pointer is on it. */
.row-text { position: relative; anchor-scope: --row-name; }
.row-text > .label { anchor-name: --row-name; }
.tabs-fold {
  position: absolute; z-index: 1; left: min(anchor(--row-name right), 100% - 18px); right: 0;
  top: calc(50% - var(--row-height) / 2); height: var(--row-height); color: var(--orca-foreground);
}
.tabs-fold svg { position: absolute; left: calc(min(6px, 100% - 18px) + 2.5px); opacity: 0; transition: opacity .12s; }
.tabs-fold:hover svg { opacity: 1; }
.row.rebuilt .tabs-fold svg { transition: none; }
/* Cut text fades out instead of ending in an ellipsis, as on Orca's card. A self scroll timeline is active only while the
   text overflows, so --cut is set on cut text alone, with no measuring in JS. */
@keyframes cut-text { from, to { --cut: 24px; } }
.row :is(.label, .detail) {
  text-overflow: clip; mask-image: linear-gradient(to right, #000 calc(100% - var(--cut, 0px)), transparent);
  animation: cut-text linear; animation-timeline: scroll(self inline);
}
/* A glint runs over the name of a working row, then pauses (waveText in view.ts): the mask repeats every --period, which main.ts
   sets through --ticks from the name's visible width, so the speed and the pause are the same on every row. The mask slides right
   while the text inside slides back by as much, so the text stands still and the compositor alone moves the wave, with no repaint.
   A glint is a narrow streak with a sharp front and a softer tail, pale on the black name in light. In dark the name is near white
   already, so the mask dims it between the glints, and the theme paints the text white for brighter glints, except a group's or a
   project's own colour. Both slides must keep one duration and one steps(), in step with the spinner (docs/timing.md). The extra --period on the
   left keeps the name covered while the mask slides; the clip hides them, or cut-text would see an overflow. */
@media (prefers-reduced-motion: no-preference) {
  .row .wave-clip { --period: calc(var(--ticks, 48) * 5.55px); --turn: calc(var(--ticks, 48) * 1.05s / 16); display: inline-block; overflow: clip; vertical-align: top; }
  .row .wave {
    display: inline-block; margin-left: calc(-1 * var(--period)); padding-left: var(--period); animation: wave var(--turn) steps(var(--ticks, 48)) infinite;
    mask: linear-gradient(to right, #000, rgb(0 0 0 / .5) 41px, rgb(0 0 0 / .4) 46px, #000 56px) 0 0 / var(--period) 100% repeat-x;
  }
  .row .wave-text { display: inline-block; animation: wave-text var(--turn) steps(var(--ticks, 48)) infinite; }
  html.dark .row .label:not(.group-colored, .project-colored) > .wave-clip { color: #fff; }
  html.dark .row .wave { mask-image: linear-gradient(to right, rgb(0 0 0 / var(--trough, .65)), rgb(0 0 0 / .85) 41px, rgb(0 0 0 / .85) 46px, rgb(0 0 0 / var(--trough, .65)) 56px); }
  html.dark .row.tab:not(.current-tab, :hover, .menu-target) .wave { --trough: .5; }
}
@keyframes wave { to { transform: translateX(var(--period)); } }
@keyframes wave-text { to { transform: translateX(calc(-1 * var(--period))); } }
/* The text after the name also fades in from under the chevron, whose place ends 20px into it (the text starts 4px after the name). */
.tabs-fold:hover + .detail { mask-image: linear-gradient(to right, transparent 20px, #000 44px, #000 calc(100% - var(--cut, 0px)), transparent); }
/* A name that reaches the chevron lying at the row's end (100cqw is .row-text) fades out before it. */
.row-text { container-type: inline-size; }
.row-text > .label:has(~ .tabs-fold:hover) { mask-image: linear-gradient(to right, #000 calc(100cqw - 34px), transparent calc(100cqw - 18px)); }
.fav, .more, .tab-close { width: 20px; height: 20px; visibility: hidden; }
.row:hover :is(.fav, .more, .tab-close), .row.menu-target :is(.fav, .more, .tab-close) { visibility: visible; }
.fav svg, .more svg, .tab-close svg { width: 14px; height: 14px; }
.fav.active svg { fill: currentColor; }
/* Orca's tooltip (ui/tooltip.tsx): bg-foreground, text-background, rounded-md, text-xs, px-3 py-1.5, a 10px arrow. */
.tooltip {
  position: fixed; z-index: 90; width: fit-content; max-width: calc(100vw - 8px); padding: 6px 12px; pointer-events: none;
  background: var(--orca-foreground); color: var(--orca-background); border-radius: 6px;
  font-size: 12px; line-height: 16px; text-wrap: balance; animation: tooltip-in .12s ease-out;
}
.tooltip-arrow {
  position: absolute; width: 10px; height: 10px; margin-left: -5px; background: var(--orca-foreground);
  border-radius: 2px; transform: rotate(45deg);
}
.tooltip-arrow.below-bubble { bottom: -3px; }
.tooltip-arrow.above-bubble { top: -3px; }
.tooltip.rich {
  width: min(300px, calc(100vw - 16px)); padding: 10px 12px; text-wrap: initial;
  background: var(--orca-popover); color: var(--orca-popover-foreground);
  border: 1px solid rgb(0 0 0 / .07); border-radius: 10px;
  box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 8px 24px rgb(0 0 0 / .08);
}
html.dark .tooltip.rich { border-color: rgb(255 255 255 / .09); box-shadow: 0 12px 32px rgb(0 0 0 / .45); }
.tooltip.rich .tooltip-arrow { background: var(--orca-popover); border: 1px solid rgb(0 0 0 / .07); }
html.dark .tooltip.rich .tooltip-arrow { border-color: rgb(255 255 255 / .09); }
.tooltip.rich .tooltip-arrow.below-bubble { bottom: -5px; border-top: 0; border-left: 0; }
.tooltip.rich .tooltip-arrow.above-bubble { top: -5px; border-right: 0; border-bottom: 0; }
.tip-card { display: flex; flex-direction: column; gap: 4px; }
.tip-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.tip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; line-height: 18px; }
.tip-tab .tip-head { align-items: flex-start; }
.tip-tab .tip-name { white-space: normal; overflow-wrap: anywhere; }
.tip-meta { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--orca-muted-foreground); font-size: 11px; line-height: 15px; }
.tip-branch { display: inline-flex; align-items: center; gap: 3px; min-width: 0; flex: 0 1 auto; }
.tip-branch svg { flex: none; width: 11px; height: 11px; }
.tip-branch-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tip-dot { flex: none; opacity: .6; }
.tip-tabs { flex: none; white-space: nowrap; }
.tip-folder { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--orca-muted-foreground); font-size: 11px; line-height: 14px; opacity: .8; }
.tip-sep { height: 1px; margin: 4px -12px; background: rgb(0 0 0 / .07); }
html.dark .tip-sep { background: rgb(255 255 255 / .1); }
.tip-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; line-height: 16px; color: var(--orca-popover-foreground); }
.tip-message {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden;
  font-size: 12px; line-height: 16px; color: color-mix(in srgb, var(--orca-popover-foreground) 80%, transparent); overflow-wrap: anywhere;
}
.tip-time { color: var(--orca-muted-foreground); font-size: 11px; line-height: 14px; }
@keyframes tooltip-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .tooltip { animation: none; } }
.footer { display: flex; align-items: flex-start; gap: 6px; padding: 4px 10px; min-height: 22px; color: var(--orca-muted-foreground); }
.footer.error { color: var(--orca-destructive); }
.footer-text { flex: 1; min-width: 0; overflow-wrap: anywhere; user-select: text; }
.footer .tool { width: 16px; height: 16px; border-radius: 4px; }
.footer .tool svg { width: 12px; height: 12px; }
/* The menu follows Orca's new-tab menu: same sizes, radii and states, on the panel's own theme variables. */
.popover {
  position: fixed; z-index: 10; width: min(288px, calc(100vw - 16px)); min-width: 11rem; padding: 6px;
  background: var(--orca-popover); color: var(--orca-popover-foreground);
  border: 1px solid rgb(0 0 0 / .07); border-radius: 12px; font-size: 13px; line-height: 16px;
  box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 8px 24px rgb(0 0 0 / .08);
}
html.dark .popover { border-color: rgb(255 255 255 / .09); box-shadow: 0 12px 32px rgb(0 0 0 / .45); }
.popover.picker { padding: 0; overflow: hidden; display: flex; flex-direction: column; max-height: calc(100vh - 16px); }
.menu { outline: none; }
.menu svg:not(.agent-icon) { stroke-width: 1.5; }
.omnibox { display: flex; align-items: center; height: 36px; margin: -4px -4px 0; padding: 0 12px; font-size: 12px; }
.omnibox-input {
  flex: 1; min-width: 0; height: 36px; padding: 0; color: var(--orca-foreground); font: inherit; font-size: 12px;
  background: transparent; border: 0; outline: none; user-select: text;
}
.omnibox-input::placeholder, .cmd-field::placeholder, .composer-input::placeholder { color: var(--orca-muted-foreground); }
.menu-separator { height: 1px; margin: 6px -6px; background: rgb(0 0 0 / .07); }
.menu-separator.flush { margin: 0 -6px 6px; }
html.dark .menu-separator { background: rgb(255 255 255 / .1); }
.icon-row { display: flex; gap: 2px; }
.icon-button {
  display: grid; place-items: center; flex: none; width: 36px; height: 28px; padding: 0; color: var(--orca-muted-foreground);
  background: none; border: 0; border-radius: 7px; outline: none; cursor: pointer;
}
.icon-button svg { width: 16px; height: 16px; }
.icon-button:hover, .icon-button:focus-visible { color: var(--orca-foreground); background: rgb(0 0 0 / .08); }
html.dark .icon-button:hover, html.dark .icon-button:focus-visible { background: rgb(255 255 255 / .14); }
.launch-row { display: flex; border-radius: 7px; }
.launch-row:hover, .launch-row:focus-within, .launch-row.open { color: var(--orca-accent-foreground); background: var(--orca-accent); }
.launch-main {
  display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; height: 36px; padding: 0 8px;
  color: var(--orca-foreground); font: inherit; font-weight: 500; text-align: left; background: none; border: 0;
  border-radius: 7px 0 0 7px; outline: none; cursor: pointer;
}
.launch-row:hover .launch-main, .launch-row:focus-within .launch-main, .launch-row.open .launch-main { color: var(--orca-accent-foreground); }
.launch-main .agent-icon { width: 14px; height: 14px; }
/* Mirrors Orca's menuItemVariants (ui/menu-item.ts): 26px row (py-[5px] px-2.5), rounded-md, 13px/16px normal, 15px muted icon, black/8 (white/14 dark) hover. */
.menu-item {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 10px; color: var(--orca-foreground);
  font: inherit; font-weight: 400; text-align: left; background: none; border: 0; border-radius: 6px; outline: none; cursor: default;
}
.omnibox.after-field { margin-top: 0; }
.project-mark { display: grid; place-items: center; flex: none; width: 15px; height: 15px; }
.project-mark > * { max-width: 15px; max-height: 15px; }
.project-field .menu-item > svg:last-child { margin-left: auto; width: 14px; height: 14px; color: currentColor; opacity: .7; }
.launch-label.placeholder { color: var(--orca-muted-foreground); }
.menu.no-project .icon-row, .menu.no-project .agent-list { opacity: .4; pointer-events: none; }
.menu-item:hover, .menu-item:focus-visible { background: rgb(0 0 0 / .08); }
html.dark .menu-item:hover, html.dark .menu-item:focus-visible { background: rgb(255 255 255 / .14); }
.menu-item.open { background: rgb(0 0 0 / .08); }
html.dark .menu-item.open { background: rgb(255 255 255 / .14); }
.menu-item[aria-haspopup] > svg:last-child { width: 14px; height: 14px; }
/* A submenu of the row menu: as wide as its items, like Orca's submenus; the agent flyout keeps its fixed width. */
.popover.submenu { width: max-content; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow-y: auto; }
.menu-item:disabled { opacity: .4; pointer-events: none; }
.menu-item svg { flex: none; width: 15px; height: 15px; color: var(--orca-muted-foreground); }
.menu-item.destructive { color: color-mix(in srgb, var(--orca-destructive) 78%, black); }
html.dark .menu-item.destructive { color: var(--orca-destructive); }
.menu-item.destructive svg { color: currentColor; }
.menu-item.destructive:hover, .menu-item.destructive:focus-visible { background: color-mix(in srgb, var(--orca-destructive) 10%, transparent); }
html.dark .menu-item.destructive:hover, html.dark .menu-item.destructive:focus-visible { background: color-mix(in srgb, var(--orca-destructive) 20%, transparent); }
.launch-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sort-radio { display: grid; place-items: center; flex: none; width: 12px; height: 12px; }
.sort-radio.on::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--orca-foreground); }
.sort-radio svg { width: 12px; height: 12px; }
.launch-segment {
  display: grid; place-items: center; flex: none; align-self: stretch; width: 36px; min-height: 24px; padding: 0; color: inherit;
  background: none; border: 0; border-left: 1px solid var(--orca-border); border-radius: 0 7px 7px 0; outline: none; cursor: pointer;
}
.launch-segment svg { width: 14px; height: 14px; }
/* Orca's "Workspace options" popover: a 16px title; the section label is MENU_LABEL_CLASS (px-2.5 pt-[5px] pb-[3px] text-2xs
   semibold muted); the segmented control is SidebarGroupByToggle (ToggleGroup outline, sm, h-6, text-[10px]) in a px-2 pt-0.5 pb-1 box. */
.popover:has(> .options) { max-height: calc(100vh - 16px); overflow-y: auto; }
.options-title { padding: 6px 8px 4px; font-size: 16px; font-weight: 600; line-height: 24px; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.options-section { padding: 5px 10px 3px; color: var(--orca-muted-foreground); font-size: 11px; font-weight: 600; line-height: 16px; }
.options-group {
  display: flex; width: calc(100% - 16px); height: 24px; margin: 2px 8px 4px; border-radius: calc(var(--orca-radius) * 0.8);
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / .05);
}
.segment {
  flex: 1 1 0; min-width: 0; height: 24px; padding: 0 4px; color: var(--orca-foreground); font: inherit; font-size: 10px; font-weight: 500;
  line-height: 20px; white-space: nowrap; background: transparent; border: 1px solid var(--orca-input); border-left-width: 0; border-radius: 0;
  outline: none; cursor: pointer; transition: color .15s, box-shadow .15s;
}
.segment:first-child { border-left-width: 1px; border-radius: calc(var(--orca-radius) * 0.8) 0 0 calc(var(--orca-radius) * 0.8); }
.segment:last-child { border-radius: 0 calc(var(--orca-radius) * 0.8) calc(var(--orca-radius) * 0.8) 0; }
.segment:hover { color: var(--orca-accent-foreground); background: var(--orca-accent); }
.segment:focus-visible { position: relative; z-index: 1; border-color: var(--orca-ring); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orca-ring) 50%, transparent); }
.segment.on, .segment.on:hover { font-weight: 600; color: var(--orca-foreground); background: color-mix(in srgb, var(--orca-foreground) 10%, transparent); }
/* Mirrors Orca's FilterToggleRow + compact SwitchIndicator (FilterToggleRow.tsx, ui/switch.tsx). */
.options-toggle {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; margin-top: 6px; padding: 6px 8px;
  color: var(--orca-foreground); font: inherit; font-size: 12px; font-weight: 500; line-height: 16px; text-align: left;
  background: transparent; border: 0; border-radius: 5px; outline: none; cursor: pointer;
}
.options-toggle:hover { background: var(--orca-muted, var(--orca-accent)); }
.options-toggle:focus-visible { box-shadow: 0 0 0 1px var(--orca-ring); }
.options-toggle-main { display: inline-flex; align-items: center; gap: 8px; }
.options-toggle-icon { display: inline-flex; color: var(--orca-muted-foreground); }
.options-toggle-icon svg { width: 14px; height: 14px; }
.switch {
  position: relative; display: inline-flex; align-items: center; flex: none; width: 24px; height: 14px; padding: 2px; border-radius: 999px;
  background: color-mix(in srgb, var(--orca-muted-foreground) 30%, transparent); transition: background-color .15s;
}
.options-toggle.on .switch { background: var(--orca-primary); }
.switch-thumb {
  display: block; width: 10px; height: 10px; border-radius: 50%;
  background: var(--orca-background); box-shadow: 0 1px 2px rgb(0 0 0 / .08); transition: transform .15s;
}
.options-toggle.on .switch-thumb { transform: translateX(10px); }
.options-nested { padding-left: 22px; }
.menu-empty { padding: 5px 10px; opacity: .4; }
.edit-form { display: flex; flex-direction: column; gap: 8px; padding: 0 2px 2px; }
.edit-label { display: flex; flex-direction: column; gap: 4px; padding: 0 6px; color: var(--orca-muted-foreground); font-size: 11px; font-weight: 600; }
.edit-input {
  height: 32px; padding: 0 8px; color: var(--orca-foreground); font: inherit; font-size: 13px; font-weight: 400; user-select: text;
  background: transparent; border: 1px solid var(--orca-input); border-radius: 7px; outline: none;
}
.edit-input:focus-visible { border-color: var(--orca-ring); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orca-ring) 50%, transparent); }
.edit-comment { height: auto; padding: 6px 8px; line-height: 18px; resize: none; }
/* The panel can be lower than the four fields; the rest is the popover's padding, border and distance to the edges. */
.details-form { max-height: calc(100vh - 32px); overflow-y: auto; }
.details-form > * { flex: none; }
.confirm-text.edit-problem { color: var(--orca-destructive); }
.edit-problem:empty { display: none; }
.confirm-text { padding: 0 8px; color: var(--orca-muted-foreground); font-size: 12px; line-height: 16px; }
.confirm-failure { max-height: 160px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.confirm-actions { display: flex; justify-content: flex-end; gap: 6px; padding: 4px 6px 2px; }
.btn.destructive, html.dark .btn.destructive { color: #fff; background: var(--orca-destructive); border-color: transparent; box-shadow: none; }
.btn.destructive:hover, html.dark .btn.destructive:hover { background: color-mix(in srgb, var(--orca-destructive) 90%, transparent); }
.edit-save { align-self: flex-end; margin: 0 6px 4px; }
.confirm-actions .edit-save { margin: 0; }
.edit-save:disabled { opacity: .5; pointer-events: none; }
/* Colour swatches of a tab's and a group's menu and of New group, after Orca's RepositoryIconColorSection (gap-2, ring-2 ring-foreground ring-offset-2 when selected,
   hover:ring-1 muted-foreground) but round. */
.swatches { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 2px; }
.swatch {
  width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; outline: none; cursor: pointer; transition: box-shadow .15s;
}
.swatch:hover { box-shadow: 0 0 0 2px var(--orca-popover), 0 0 0 3px var(--orca-muted-foreground); }
.swatch[aria-checked='true'] { box-shadow: 0 0 0 2px var(--orca-popover), 0 0 0 4px var(--orca-foreground); }
.swatch:focus-visible { box-shadow: 0 0 0 2px var(--orca-popover), 0 0 0 4px var(--orca-foreground), 0 0 0 7px color-mix(in srgb, var(--orca-ring) 50%, transparent); }
/* Smaller, so Orca's ten fit in one line. */
.color-row-title { padding: 6px 10px 2px; font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground); }
.color-row { padding: 6px 10px; }
.edit-label .color-row { padding: 4px 2px; }
.color-row .swatch { width: 16px; height: 16px; }
.swatch.none {
  border: 1px solid var(--orca-muted-foreground);
  background: linear-gradient(to top right, transparent calc(50% - .5px), var(--orca-muted-foreground) calc(50% - .5px) calc(50% + .5px), transparent calc(50% + .5px));
}
/* As Orca's compact picker: its palette without the default gray. */
.swatch.automatic { background: conic-gradient(#ef4444, #f97316, #eab308, #22c55e, #14b8a6, #8b5cf6, #ec4899, #ef4444); }
.setup { display: flex; flex-direction: column; width: 100%; min-height: 0; }
.cmd-input { display: flex; align-items: center; flex: none; height: 40px; padding: 0 10px; border-bottom: 1px solid var(--orca-border); }
.cmd-input svg { flex: none; width: 14px; height: 14px; margin-right: 8px; opacity: .5; }
.cmd-back {
  display: grid; place-items: center; flex: none; width: 24px; height: 24px; margin: 0 4px 0 -4px; padding: 0;
  color: var(--orca-muted-foreground); background: none; border: 0; border-radius: 6px; outline: none; cursor: pointer;
}
.cmd-back:hover, .cmd-back:focus-visible { color: var(--orca-foreground); background: color-mix(in srgb, var(--orca-foreground) 8%, transparent); }
.cmd-input .cmd-back svg { margin: 0; opacity: 1; }
.cmd-field {
  flex: 1; min-width: 0; height: 100%; padding: 0; color: inherit; font: inherit; font-size: 13px;
  background: transparent; border: 0; outline: none; user-select: text;
}
.cmd-list { flex: 0 1 auto; min-height: 0; max-height: 224px; padding: 4px; overflow: auto; }
.cmd-item { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 8px; border-radius: 6px; cursor: default; }
.cmd-item.active { background: color-mix(in srgb, var(--orca-foreground) 12%, var(--orca-popover)); }
html.dark .cmd-item.active { background: color-mix(in srgb, var(--orca-foreground) 8%, var(--orca-popover)); }
.cmd-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmd-check { display: grid; place-items: center; flex: none; width: 14px; height: 14px; color: var(--orca-muted-foreground); }
.cmd-check svg { width: 14px; height: 14px; }
.setup-note { flex: none; padding: 6px 10px; color: var(--orca-muted-foreground); font-size: 12px; user-select: text; }
.setup-efforts {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px; flex: none; min-height: 36px; padding: 6px 10px;
  border-top: 1px solid var(--orca-border);
}
.seg {
  height: 24px; min-width: 24px; padding: 0 8px; color: var(--orca-muted-foreground); font: inherit; font-size: 12px; font-weight: 500;
  white-space: nowrap; background: transparent; border: 0; border-radius: 6px; outline: none; cursor: pointer;
}
.seg:hover, .seg:focus-visible { color: var(--orca-foreground); }
.seg.on { color: var(--orca-foreground); background: color-mix(in srgb, var(--orca-foreground) 12%, transparent); }
html.dark .seg.on { background: var(--orca-accent); }
.setup-prompt { flex: none; padding: 8px; }
.composer {
  padding: 6px; background: var(--orca-background); border: 1px solid color-mix(in srgb, var(--orca-foreground) 10%, transparent);
  border-radius: 12px; box-shadow: 0 1px 2px rgb(0 0 0 / .05);
}
html.dark .composer { background: color-mix(in srgb, var(--orca-foreground) 4%, transparent); }
.composer-input {
  display: block; width: 100%; min-height: 28px; max-height: calc(6 * 20px + 8px); padding: 4px 8px; overflow-y: auto; resize: none;
  color: inherit; font: inherit; font-size: 14px; line-height: 20px; background: transparent; border: 0; outline: none; user-select: text;
}
.setup-actions { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; flex: none; padding: 0 8px 8px; }
.btn {
  display: flex; align-items: center; gap: 6px; min-width: 0; height: 32px; padding: 0 12px; color: var(--orca-foreground);
  font: inherit; font-size: 14px; font-weight: 500; line-height: 20px; white-space: nowrap; background: var(--orca-background);
  border: 1px solid var(--orca-border); border-radius: 6px; box-shadow: 0 1px 2px rgb(0 0 0 / .05); outline: none; cursor: pointer;
}
html.dark .btn { background: color-mix(in srgb, var(--orca-input) 30%, transparent); border-color: var(--orca-input); }
.btn:hover, html.dark .btn:hover { color: var(--orca-accent-foreground); background: var(--orca-accent); }
.btn:focus-visible { border-color: var(--orca-ring); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orca-ring) 50%, transparent); }
.btn.primary, html.dark .btn.primary { color: var(--orca-primary-foreground); background: var(--orca-primary); border-color: transparent; box-shadow: none; }
.btn.primary:hover, html.dark .btn.primary:hover { color: var(--orca-primary-foreground); background: color-mix(in srgb, var(--orca-primary) 90%, transparent); }
.btn.ghost, html.dark .btn.ghost { background: transparent; border-color: transparent; box-shadow: none; }
.btn.ghost:hover, html.dark .btn.ghost:hover { background: var(--orca-accent); }
.btn.ghost:focus-visible { border-color: var(--orca-ring); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orca-ring) 50%, transparent); }
.btn svg { flex: none; width: 16px; height: 16px; }
.btn-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; text-align: left; }
.keys { display: inline-flex; align-items: center; gap: 2px; flex: none; font-size: 11px; line-height: 1; opacity: .6; }
.keys svg { width: 12px; height: 12px; }
[hidden] { display: none !important; }
`
