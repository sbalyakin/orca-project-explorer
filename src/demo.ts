// Made-up projects, tabs and agents for the headless panel (`scripts/panel.mjs`) and the store screenshots (`scripts/screenshots.mjs`).
// The plugin itself never imports this.
import type { AgentText, BoardStatus, InstalledAgent, ModelCatalog, ProjectTree, TabAgent, TreeNode, WorkspaceMenuState, WorkspaceTab, WorkspaceTabs } from './types'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export function demoTree(now: number = Date.now()): ProjectTree {
  return {
    nodes: [
      {
        kind: 'group',
        key: 'group:~/work',
        label: '~/work',
        children: [
          {
            kind: 'workspace',
            key: 'demo:web-platform',
            workspaceId: 'demo:web-platform',
            path: '/demo/web-platform',
            local: true,
            git: true,
            label: 'web-platform',
            linked: false,
            icon: { type: 'lucide', name: 'Globe' },
            color: '#3b82f6',
            attention: 'none',
            children: [
              {
                kind: 'workspace',
                key: 'demo:web-platform:main',
                workspaceId: 'demo:web-platform',
                path: '/demo/web-platform',
                local: true,
                git: true,
                label: 'web-platform',
                detail: 'main',
                linked: false,
                primary: true,
                attention: 'none',
                activeAt: now - 3 * HOUR,
                terminals: 1,
                children: []
              },
              {
                kind: 'workspace',
                key: 'demo:web-platform:auth',
                workspaceId: 'demo:web-platform:auth',
                path: '/demo/web-platform/auth',
                local: true,
                git: true,
                label: 'feature/oauth-pkce',
                detail: 'feature/oauth-pkce',
                linked: true,
                attention: 'working',
                activeAt: now - 15_000,
                terminals: 2,
                children: []
              },
              {
                kind: 'workspace',
                key: 'demo:web-platform:billing',
                workspaceId: 'demo:web-platform:billing',
                path: '/demo/web-platform/billing',
                local: true,
                git: true,
                label: 'fix/invoice-tax',
                detail: 'fix/invoice-tax',
                linked: true,
                attention: 'permission',
                unread: true,
                activeAt: now - 4 * MIN,
                terminals: 1,
                children: []
              }
            ]
          },
          {
            kind: 'group',
            key: 'group:~/work/backend',
            label: 'backend',
            children: [
              {
                kind: 'workspace',
                key: 'demo:api-gateway',
                workspaceId: 'demo:api-gateway',
                path: '/demo/api-gateway',
                local: true,
                git: true,
                label: 'api-gateway',
                detail: 'feat/rate-limits',
                linked: false,
                icon: { type: 'lucide', name: 'Server' },
                color: '#10b981',
                attention: 'unread',
                unread: true,
                activeAt: now - 12 * MIN,
                terminals: 1,
                children: []
              },
              {
                kind: 'workspace',
                key: 'demo:analytics-db',
                workspaceId: 'demo:analytics-db',
                path: '/demo/analytics-db',
                local: true,
                git: true,
                label: 'analytics-db',
                detail: 'migrations/q4',
                linked: false,
                icon: { type: 'lucide', name: 'Database' },
                color: '#14b8a6',
                attention: 'none',
                activeAt: now - 5 * HOUR,
                children: []
              }
            ]
          },
          {
            kind: 'group',
            key: 'group:~/work/clients',
            label: 'clients',
            children: [
              {
                kind: 'workspace',
                key: 'demo:design-system',
                workspaceId: 'demo:design-system',
                path: '/demo/design-system',
                local: true,
                git: true,
                label: 'design-system',
                detail: 'main',
                linked: false,
                icon: { type: 'lucide', name: 'Palette' },
                color: '#8b5cf6',
                attention: 'none',
                activeAt: now - 2 * HOUR,
                children: []
              },
              {
                kind: 'workspace',
                key: 'demo:mobile-app',
                workspaceId: 'demo:mobile-app',
                path: '/demo/mobile-app',
                local: true,
                git: true,
                label: 'mobile-app',
                detail: 'feat/offline-sync',
                linked: false,
                icon: { type: 'lucide', name: 'Rocket' },
                color: '#ec4899',
                attention: 'working',
                activeAt: now - 3 * MIN,
                terminals: 1,
                children: []
              }
            ]
          }
        ]
      },
      {
        kind: 'group',
        key: 'group:~/oss',
        label: '~/oss',
        children: [
          {
            kind: 'workspace',
            key: 'demo:orca-project-explorer',
            workspaceId: 'demo:orca-project-explorer',
            path: '/demo/orca-project-explorer',
            local: true,
            git: true,
            label: 'orca-project-explorer',
            detail: 'main',
            linked: false,
            icon: { type: 'lucide', name: 'Layers' },
            color: '#f59e0b',
            attention: 'monitoring',
            activeAt: now - 28 * MIN,
            terminals: 2,
            children: []
          },
          {
            kind: 'workspace',
            key: 'demo:tiny-router',
            workspaceId: 'demo:tiny-router',
            path: '/demo/tiny-router',
            local: true,
            git: true,
            label: 'tiny-router',
            detail: 'v2-rewrite',
            linked: false,
            icon: { type: 'lucide', name: 'SquareTerminal' },
            color: '#06b6d4',
            attention: 'none',
            activeAt: now - 1 * DAY,
            children: []
          },
          {
            kind: 'workspace',
            key: 'demo:cli-tools',
            workspaceId: 'demo:cli-tools',
            path: '/demo/cli-tools',
            local: true,
            git: true,
            label: 'cli-tools',
            detail: 'fix/ansi-width',
            linked: false,
            icon: { type: 'lucide', name: 'Wrench' },
            color: '#f97316',
            attention: 'unread',
            unread: true,
            activeAt: now - 42 * MIN,
            children: []
          }
        ]
      },
      {
        kind: 'group',
        key: 'group:~/labs',
        label: '~/labs',
        children: [
          {
            kind: 'workspace',
            key: 'demo:ai-copilot',
            workspaceId: 'demo:ai-copilot',
            path: '/demo/ai-copilot',
            local: true,
            git: true,
            label: 'ai-copilot',
            detail: 'exp/tool-streaming',
            linked: false,
            icon: { type: 'lucide', name: 'Bot' },
            color: '#6366f1',
            attention: 'permission',
            unread: true,
            activeAt: now - 2 * MIN,
            terminals: 2,
            children: []
          },
          {
            kind: 'workspace',
            key: 'demo:docs-site',
            workspaceId: 'demo:docs-site',
            path: '/demo/docs-site',
            local: true,
            git: true,
            label: 'docs-site',
            detail: 'main',
            linked: false,
            icon: { type: 'lucide', name: 'Code2' },
            color: '#84cc16',
            attention: 'none',
            activeAt: now - 2 * DAY,
            children: []
          }
        ]
      }
    ]
  }
}

/** Orca's own four columns. */
const DEMO_BOARD: BoardStatus[] = [
  { id: 'todo', label: 'Todo' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'in-review', label: 'In review' },
  { id: 'completed', label: 'Done' }
]

/** No demo workspace is pinned or muted, or has a comment or a link; all are in progress. */
export function demoMenuState(nodes: readonly TreeNode[] = demoTree().nodes): Record<string, WorkspaceMenuState> {
  const state: WorkspaceMenuState = { pinned: false, muted: false, comment: '', issue: null, pullRequest: null, status: { board: DEMO_BOARD, current: 'in-progress' }, descendants: [], hasCheckouts: false }
  return Object.assign({}, ...nodes.map((node) => ({ ...(node.kind === 'workspace' ? { [node.workspaceId]: state } : {}), ...demoMenuState(node.children) })))
}

export function demoTexts(): Record<string, AgentText> {
  return {
    'demo:web-platform': {
      title: 'Sync staging env variables',
      message: 'Updated .env.example and verified all 18 tests pass.'
    },
    'demo:web-platform:auth': {
      title: 'Add PKCE verifier to OAuth flow',
      message: 'Running integration suite for token refresh edge cases...'
    },
    'demo:web-platform:billing': {
      title: 'Fix VAT rounding on EU invoices',
      message: 'Waiting for approval to run database migration in local Docker.'
    },
    'demo:api-gateway': {
      title: 'Per-tenant sliding window limiter',
      message: 'Implemented Redis Lua script and added burst tests.'
    },
    'demo:design-system': {
      title: 'Audit dark mode contrast tokens',
      message: 'All button and badge pairs now meet WCAG AA.'
    },
    'demo:orca-project-explorer': {
      title: 'Prepare v0.1.0 release',
      message: 'Manifest validated and all 26 test files are green.'
    },
    'demo:tiny-router': {
      title: 'Benchmark wildcard matching',
      message: 'Radix tree lookup is 3.4x faster on 500 routes.'
    },
    'demo:mobile-app': {
      title: 'Background SQLite sync queue',
      message: 'Implementing retry backoff for flaky cellular connections...'
    },
    'demo:analytics-db': {
      title: 'Partition events table by month',
      message: 'Dry-run migration completed in 1.2s with zero lock waits.'
    },
    'demo:cli-tools': {
      title: 'Fix CJK width in table alignment',
      message: 'Added east-asian-width check and snapshot tests.'
    },
    'demo:ai-copilot': {
      title: 'Stream partial tool-call arguments',
      message: 'Waiting for confirmation to run live eval suite.'
    },
    'demo:docs-site': {
      title: 'Add keyboard shortcuts reference',
      message: 'Published updated navigation guide and search index.'
    }
  }
}

const tab = (kind: WorkspaceTab['kind'], id: string, title: string, rest: Partial<WorkspaceTab> = {}): WorkspaceTab => ({ kind, id, worktree: 'demo', title, ...rest })
const file = (path: string, rest: Partial<WorkspaceTab> = {}): WorkspaceTab =>
  tab('file', `file:${path}`, path.slice(path.lastIndexOf('/') + 1), { filePath: `/demo/${path}`, relativePath: path, local: true, ...rest })

export function demoTabs(now: number = Date.now()): WorkspaceTabs {
  return {
    'demo:web-platform:auth': [
      tab('chat', 'chat:pkce', 'Add PKCE verifier to OAuth flow', { agent: 'claude', sessionId: 'pkce', state: 'working', activeAt: now - 15_000, color: '#3b82f6', pinned: true, active: true }),
      tab('chat', 'chat:refresh', 'Try rotating refresh tokens', { agent: 'claude', sessionId: 'refresh', state: 'done', forked: true, unread: true, activeAt: now - 6 * MIN, color: '#a855f7' }),
      tab('chat', 'chat:review', 'Review the token storage', { agent: 'codex', sessionId: 'review', state: 'done', activeAt: now - 25 * MIN }),
      tab('terminal', 'term:dev', 'npm run dev', { terminal: 'term_dev', running: ['node'], color: '#22c55e' }),
      tab('browser', 'web:login', 'Sign in · localhost:3000', { pageId: 'login' }),
      file('src/auth/pkce.ts', { git: 'A' }),
      file('src/auth/session.ts', { git: 'M', unsaved: true })
    ],
    'demo:api-gateway': [
      tab('chat', 'chat:limiter', 'Per-tenant sliding window limiter', { agent: 'codex', sessionId: 'limiter', state: 'done', unread: true, activeAt: now - 12 * MIN }),
      tab('terminal', 'term:redis', 'redis-cli monitor', { terminal: 'term_redis', running: ['redis-cli'] }),
      file('limits/window.lua', { git: 'M' })
    ],
    'demo:ai-copilot': [
      tab('terminal', 'term:evals', 'Stream partial tool-call arguments', { terminal: 'term_evals', agent: 'claude', paneKey: 'evals' }),
      file('README.md')
    ]
  }
}

/** The agents of `demoTabs` that run in a terminal. */
export function demoAgents(now: number = Date.now()): TabAgent[] {
  return [{ paneKey: 'evals', state: 'waiting', updatedAt: now - 2 * MIN }]
}

export function demoInstalled(): InstalledAgent[] {
  return [
    { id: 'claude', name: 'Claude' },
    { id: 'codex', name: 'Codex' },
    { id: 'opencode', name: 'OpenCode' },
    { id: 'cursor', name: 'Cursor' },
    { id: 'pi', name: 'Pi' }
  ]
}

export function demoModels(now: number = Date.now()): ModelCatalog {
  const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
  return {
    agent: 'claude',
    models: [
      { id: 'opus', label: 'Opus', efforts, defaultEffort: 'high', isDefault: true },
      { id: 'sonnet', label: 'Sonnet', efforts, defaultEffort: 'high' },
      { id: 'haiku', label: 'Haiku', efforts: [] }
    ],
    fetchedAt: now,
    supported: true
  }
}
