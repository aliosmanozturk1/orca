// Nerede Kaldım fork: İşler on the phone, above the computer's project list. Jobs from the Nerede Kaldım
// board on shelves (read through the desktop), the Üs apps as links, and a tap continues a job's session
// on the computer and opens it here.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { pressedStyle, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useHostClient } from '../transport/connection/host-client-hooks'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import { openExternalLink } from '../platform/external-links/external-link'
import { ago, nowSec, scopeOf, shelve, type Board, type Job } from './nk-board-model'
import { nkBoardRead, nkResumeWrite } from './nk-operations'

type ShellApp = { id: string; title: string; open: string; url: string }

const BOARD_ORIGIN = 'https://mac-mini.olm-pyruvate.ts.net:8448'
const SCOPES = [
  { id: '', label: 'Hepsi' },
  { id: 'kisisel', label: 'Kişisel' },
  { id: 'is', label: 'Unicornary' }
] as const

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function NkMobileIsler({ hostId }: { hostId: string | undefined }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const { client } = useHostClient(hostId)
  const openSession = useOpenMobileSession()
  const [board, setBoard] = useState<Board | null>(null)
  const [apps, setApps] = useState<ShellApp[]>([])
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState('')
  const [folded, setFolded] = useState(false)
  const [shown, setShown] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!client) return
    try {
      const state = nkBoardRead.interpret(await nkBoardRead.request(client, { path: '/api/state' }))
      setBoard(state.data as Board)
      setError(null)
      const listed = nkBoardRead.interpret(await nkBoardRead.request(client, { path: '/api/apps' }))
      const list = (listed.data as { apps?: ShellApp[] }).apps ?? []
      setApps(list.filter((a) => a.open !== 'native'))
    } catch (e) {
      setError(message(e))
    }
  }, [client])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 60_000)
    return () => clearInterval(timer)
  }, [load])

  const shelves = useMemo(() => (board ? shelve(board, scope) : null), [board, scope])

  const openJob = async (job: Job): Promise<void> => {
    if (!client || !hostId) return
    const s = (job.sessions ?? []).find((x) => x.tool === 'claude' || x.tool === 'codex')
    if (!s) {
      Alert.alert(job.title, 'Bu işin devam ettirilecek bir Claude ya da Codex oturumu yok.')
      return
    }
    setBusy(job.key)
    try {
      const where = nkResumeWrite.interpret(
        await nkResumeWrite.request(client, {
          tool: s.tool as 'claude' | 'codex',
          id: s.id,
          title: s.title,
          cwd: s.cwd,
          machine: s.machine === 'mini' ? 'mini' : 'air',
          via: s.via ?? null,
          ...(s.path ? { path: s.path } : {})
        })
      )
      if (where.worktreeId) {
        openSession({ hostId, worktreeId: where.worktreeId, paneKey: where.paneKey ?? undefined, name: job.title })
      } else if (where.moved) {
        Alert.alert(job.title, 'Oturum bilgisayarda, taşındığı projede açıldı.')
      }
    } catch (e) {
      Alert.alert(job.title, message(e))
    } finally {
      setBusy(null)
    }
  }

  const row = (job: Job) => {
    const wait = shelves?.waitingOf(job)
    const fresh = !job.manual && nowSec() - (job.last_human ?? 0) < 15 * 60
    const line = wait && job.next ? job.next : job.where
    return (
      <Pressable
        key={job.key}
        accessibilityRole="button"
        onPress={() => void openJob(job)}
        disabled={busy === job.key}
        style={({ pressed }) => [styles.row, pressed && pressedStyle]}
      >
        <View
          style={[
            styles.dot,
            { backgroundColor: fresh ? colors.statusGreen : wait ? colors.statusAmber : colors.textMuted }
          ]}
        />
        <View style={styles.rowText}>
          <View style={styles.rowTop}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {job.title}
            </Text>
            <Text style={styles.meta}>{busy === job.key ? 'açılıyor…' : ago(shelves?.touched(job))}</Text>
          </View>
          {line ? (
            <Text style={styles.rowLine} numberOfLines={2}>
              {line}
            </Text>
          ) : null}
        </View>
      </Pressable>
    )
  }

  const group = (id: string, label: string, jobs: Job[], foldable: boolean, tone?: string) => {
    if (!jobs.length) return null
    const open = !foldable || shown[id]
    const Chevron = open ? ChevronDown : ChevronRight
    return (
      <View key={id} style={styles.group}>
        <Pressable
          disabled={!foldable}
          onPress={() => setShown((s) => ({ ...s, [id]: !s[id] }))}
          style={styles.groupHead}
        >
          <Text style={[styles.groupLabel, tone ? { color: tone } : null]}>
            {label} <Text style={styles.count}>{jobs.length}</Text>
          </Text>
          {foldable ? <Chevron size={14} color={colors.textMuted} /> : null}
        </Pressable>
        {open ? jobs.map(row) : null}
      </View>
    )
  }

  if (!hostId) return null
  const FoldIcon = folded ? ChevronRight : ChevronDown
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Pressable onPress={() => setFolded((f) => !f)} style={styles.titleWrap} accessibilityRole="button">
          <FoldIcon size={16} color={colors.textSecondary} />
          <Text style={styles.title}>İşler</Text>
        </Pressable>
        <View style={styles.scopes}>
          {SCOPES.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => setScope(s.id)}
              style={[styles.scope, scope === s.id && styles.scopeOn]}
            >
              <Text style={[styles.scopeText, scope === s.id && styles.scopeTextOn]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {folded ? null : (
        <>
          {apps.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.apps}>
              {apps.map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() => void openExternalLink(new URL(a.url, BOARD_ORIGIN + '/').toString())}
                  style={({ pressed }) => [styles.app, pressed && pressedStyle]}
                >
                  <Text style={styles.appText}>{a.title}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {error ? (
            <Text style={styles.note}>İşler yüklenemedi: {error}</Text>
          ) : !shelves ? (
            <Text style={styles.note}>Yükleniyor…</Text>
          ) : (
            <>
              {group('simdi', 'Şimdi', shelves.now, false)}
              {group('bekliyor', 'Senden bekliyor', shelves.waiting, false, colors.statusAmberText)}
              {group('sirada', 'Sırada', shelves.next, true)}
              {group('rafta', 'Rafta', shelves.later, true)}
            </>
          )}
        </>
      )}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  box: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 14,
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs
  },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { ...type.sectionHeaderProminent, color: colors.textPrimary },
  scopes: { flexDirection: 'row', gap: spacing.xxs },
  scope: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: 8 },
  scopeOn: { backgroundColor: colors.bgRaised },
  scopeText: { ...type.meta, color: colors.textMuted },
  scopeTextOn: { color: colors.textPrimary },
  apps: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  app: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xsm,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  appText: { ...type.buttonCompact, color: colors.textPrimary },
  note: { ...type.footnote, color: colors.textMuted, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  group: { marginTop: spacing.xs },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxs
  },
  groupLabel: { ...type.sectionHeader, color: colors.textSecondary },
  count: { ...type.meta, color: colors.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  rowText: { flex: 1, minWidth: 0 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowTitle: { ...type.rowTitle, flex: 1, color: colors.textPrimary, fontWeight: '500' },
  rowLine: { ...type.rowSubtitle, color: colors.textMuted, marginTop: 2 },
  meta: { ...type.meta, color: colors.textMuted }
}))
