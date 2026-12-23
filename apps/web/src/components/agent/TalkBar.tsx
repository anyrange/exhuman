import type {AgentTalk} from '@exhuman/contracts'
import * as Exit from 'effect/Exit'
import {ChevronsUpDown, Plus, Trash2, X} from 'lucide-react'
import {useState} from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog'
import {Button} from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {Spinner} from '~/components/ui/spinner'
import {useCommand} from '~/hooks/useCommand'
import {WorkDot} from './WorkDot'

function ForgetDialog({
  talk,
  open,
  onClose,
}: {
  readonly talk: AgentTalk
  readonly open: boolean
  readonly onClose: (forgotten: boolean) => void
}) {
  const {invoke, pending} = useCommand('agent.forget')
  const forget = async () => {
    const exit = await invoke('agent.forget', {thread: talk.thread}, {session: talk.session})
    onClose(Exit.isSuccess(exit))
  }
  return (
    <AlertDialog open={open} onOpenChange={next => (next ? undefined : onClose(false))}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
          <AlertDialogDescription>
            “{talk.title}” goes away and cannot be brought back. The character stays as it is.
            {talk.running ? ' The agent stops.' : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void forget()}>
            {pending ? <Spinner data-icon="inline-start" /> : null}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Which chat is open, the others, a new one, and a way to delete it. */
export function TalkBar({
  talks,
  current,
  onOpen,
  onNew,
  onClose,
}: {
  readonly talks: ReadonlyArray<AgentTalk>
  readonly current: AgentTalk | undefined
  readonly onOpen: (thread: string) => void
  readonly onNew: () => void
  readonly onClose: () => void
}) {
  const [forgetting, setForgetting] = useState(false)
  return (
    <div className="flex h-10 shrink-0 items-center gap-0.5 border-b px-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={talks.length === 0}
          render={<Button variant="ghost" className="min-w-0 shrink" title="Your chats about this character" />}
        >
          <span className="min-w-0 truncate">{current?.title ?? 'New chat'}</span>
          {talks.length === 0 ? null : <ChevronsUpDown data-icon="inline-end" className="opacity-50" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          <DropdownMenuRadioGroup value={current?.thread ?? ''} onValueChange={thread => onOpen(String(thread))}>
            {talks.map(talk => (
              <DropdownMenuRadioItem key={talk.thread} value={talk.thread} closeOnClick>
                <WorkDot work={talk.waiting ? 'waiting' : talk.running ? 'working' : 'idle'} />
                <span className="min-w-0 truncate">{talk.title}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="flex-1" />
      {current === undefined ? null : (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Delete this chat"
            title="Delete this chat"
            onClick={() => setForgetting(true)}
          >
            <Trash2 />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="New chat" title="New chat" onClick={onNew}>
            <Plus />
          </Button>
          <ForgetDialog
            talk={current}
            open={forgetting}
            onClose={forgotten => {
              setForgetting(false)
              if (forgotten) onNew()
            }}
          />
        </>
      )}
      <Button variant="ghost" size="icon-sm" aria-label="Close the chat" title="Close the chat" onClick={onClose}>
        <X />
      </Button>
    </div>
  )
}
