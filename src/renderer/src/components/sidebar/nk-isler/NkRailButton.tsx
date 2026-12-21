// Nerede Kaldım fork: the app shell's rail buttons, one per app the mini lists.
import React from 'react'
import { Activity, Bot, Box, Flag, Globe, Image, Lightbulb, Server, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  RailItem
} from '@/components/app-rail/AppRailButton'
import { NkShellPortal } from './NkBoardPage'
import {
  appUrl,
  openInOrcaBrowser,
  setNkPage,
  useNkPage,
  useShellApps,
  useShellFileBridge,
  type ShellApp
} from './nk-shell'
import { message } from './nk-ui'

const ICONS: Record<string, LucideIcon> = {
  flag: Flag,
  bot: Bot,
  box: Box,
  lightbulb: Lightbulb,
  activity: Activity,
  server: Server,
  image: Image,
  globe: Globe
}

function open(app: ShellApp, current: string | null): void {
  if (app.open === 'tab') {
    setNkPage(null)
    void openInOrcaBrowser(appUrl(app)).catch((e) => toast.error(message(e)))
    return
  }
  setNkPage(current === app.id ? null : app.id)
}

export function NkRailButton(): React.JSX.Element {
  const current = useNkPage()
  const apps = useShellApps()
  useShellFileBridge()
  const ref = React.useRef<HTMLDivElement | null>(null)
  return (
    <div ref={ref} className="flex flex-col items-center gap-3.5">
      {apps.map((app) => {
        const Icon = ICONS[app.icon ?? ''] ?? Globe
        const active = current === app.id
        return (
          <RailItem key={app.id} tooltip={app.title}>
            <button
              type="button"
              data-nk-shell-app={app.id}
              aria-label={app.title}
              aria-pressed={app.open === 'tab' ? undefined : active}
              onClick={() => open(app, current)}
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-muted-foreground',
                active
                  ? 'bg-worktree-sidebar-foreground/10 text-foreground'
                  : 'text-muted-foreground hover:bg-worktree-sidebar-foreground/6 [&>svg]:opacity-80 hover:[&>svg]:opacity-100'
              )}
            >
              <Icon size={APP_RAIL_ICON_SIZE} strokeWidth={APP_RAIL_ICON_STROKE_WIDTH} aria-hidden />
            </button>
          </RailItem>
        )
      })}
      <NkShellPortal anchor={ref} apps={apps} />
    </div>
  )
}
