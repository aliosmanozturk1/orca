# Nerede Kaldım fork of Orca

This fork adds one thing to Orca: an "İşler" section in the left sidebar that lists work without a
project (desktop-root agent sessions and jobs from the Nerede Kaldım board), shelved as Şimdi /
Senden bekliyor / Sırada. Clicking a job resumes its newest session in Orca.

The patch is kept small so it rebases onto new Orca releases cleanly:

- `src/renderer/src/components/sidebar/nk-isler/IslerSection.tsx`: the whole section (new file).
- `src/renderer/src/components/sidebar/index.tsx`: two lines, the import and the mount after the
  existing sections.

Data and actions go through the `local.nerede-kaldim` Orca plugin (commands `isler.state`,
`isler.resume`, `isler.new`, `isler.lane`), which lives with the board server in the
nerede-kaldim project. Without the plugin the section shows a load error and nothing else changes.

Branch `nk/isler` sits on the newest Orca release tag. To move to a new release: rebase `nk/isler`
onto the new `vX.Y.Z` tag, build with `pnpm build:mac`, and install the app.
