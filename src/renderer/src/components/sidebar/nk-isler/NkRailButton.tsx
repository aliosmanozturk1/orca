// Nerede Kaldım fork: the app-rail button that opens the full board.
import React from 'react'
import { Flag } from 'lucide-react'
import { cn } from '@/lib/class-names'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  RailItem
} from '@/components/app-rail/AppRailButton'
import { NkBoardPortal, setNkBoardOpen, useNkBoardOpen } from './NkBoardPage'

export function NkRailButton(): React.JSX.Element {
  const open = useNkBoardOpen()
  const ref = React.useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <RailItem tooltip="Nerede kaldım">
        <button
          ref={ref}
          type="button"
          aria-label="Nerede kaldım"
          aria-pressed={open}
          onClick={() => setNkBoardOpen(!open)}
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-muted-foreground',
            open
              ? 'bg-worktree-sidebar-foreground/10 text-foreground'
              : 'text-muted-foreground hover:bg-worktree-sidebar-foreground/6 [&>svg]:opacity-80 hover:[&>svg]:opacity-100'
          )}
        >
          <Flag size={APP_RAIL_ICON_SIZE} strokeWidth={APP_RAIL_ICON_STROKE_WIDTH} aria-hidden />
        </button>
      </RailItem>
      <NkBoardPortal anchor={ref} />
    </>
  )
}
