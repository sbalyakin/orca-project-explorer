# Project properties: what reads and changes them

Moved here from `host-api.md` on 2026-12-29; facts keep their dates. A project's group is in `host-api.md`, `Project groups`.

- Name, icon (`repoIcon`) and colour (`badgeColor`): read through `repo.list` or `orca project list --json`. No host method or CLI command changes them; internal `repo.update` `{repo: "id:<repoId>", updates}` does (schema read from 1.4.324, 2026-12-28; `displayName` and `badgeColor` tried live that day on a throwaway repository, both showed in both lists; see `edit-details.md`).
  - `updates`: `displayName`, `badgeColor`, `repoIcon`, `upstream`, `hookSettings`, `setupAgentStartupPolicy`, `editorFormatter`, `worktreeBaseRef`, `worktreeBasePath`, `kind`, `symlinkPaths`, `dictationTerms`, `issueSourcePreference`, `defaultJiraProject`, `ghAccount`, `forkSyncMode`, `agentWorkspaceTrust`, `externalWorktreeVisibility`, and possibly more.
- CLI that does change a project: `orca repo set-base-ref --ref <ref>`, `orca repo set --external-worktree-visibility show|hide|inherit`, `orca repo set --browser-profile <id>|inherit`. `orca project setup-update --display-name` is a host setup name; not checked whether it changes what the tree shows.
