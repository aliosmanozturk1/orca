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
  - `nk-shell.ts`: the app shell. The rail shows one button per app listed by the board server's
    `/api/apps` (`data/apps.json` on the mini). `open: native` is built in (the board), `frame` opens
    the site as a full page over the main area, `tab` opens it in an Orca browser tab (for sites that
    refuse to be framed). The same list is the phone home page at `/home`.
    Framed pages get `?in=orca`; they may post `nk-open-file` / `nk-reveal-file` with an STL/3MF path under
    /Users to open it in its default app (the slicer) or show it in Finder.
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
