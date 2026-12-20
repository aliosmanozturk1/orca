# Nerede Kaldım fork of Orca

This fork adds one thing to Orca: an "İşler" section in the left sidebar that lists work without a
project (desktop-root agent sessions and jobs from the Nerede Kaldım board), shelved as Şimdi /
Senden bekliyor / Sırada. Clicking a job resumes its newest session in Orca.

The patch is kept small so it rebases onto new Orca releases cleanly:

- `src/renderer/src/components/sidebar/nk-isler/`: the whole feature (new files).
  - `IslerSection.tsx`: the left-sidebar section (open sessions and shelves).
  - `NkRailButton.tsx`, `NkBoardPage.tsx`: an app-rail button that opens the full board over the main
    area (idea box with microphone, brain dump, four shelf columns, job detail with resume).
  - `nk-ui.tsx`: shared board state hook, idea box and job detail.
  - `nk-board.ts`: the Nerede Kaldım board server (jobs, ideas, dumps, Whisper) and shelving rules.
  - `nk-orca.ts`: Orca actions through its own runtime calls (`worktree.ps`, `terminal.focus`,
    `terminal.create`) and its new-agent launcher (`launchAgentInNewTabWithOutcome`).
- `src/renderer/src/components/sidebar/index.tsx`: two lines, the import and the mount after the
  existing sections.
- `src/renderer/src/components/app-rail/AppRail.tsx`: two lines, the import and the rail button.

No Orca plugin is needed. Project-less sessions live in a hidden "Desktop" folder project
(`orca repo add --path ~/Desktop --kind folder`, then `orca repo hide`). The board server URL defaults to
the mini's tailnet address and can be overridden with `localStorage['nk-server-url']`.

Branch `nk/isler` sits on the newest Orca release tag. To move to a new release: rebase `nk/isler`
onto the new `vX.Y.Z` tag, build with `pnpm build:mac`, and install the app.
