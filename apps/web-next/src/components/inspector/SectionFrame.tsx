import type { LucideIcon } from "lucide-react";
import { useMemo, useRef, type ReactNode, type RefObject } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { GenericSection } from "~/components/sections/GenericSection";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useCommand } from "~/hooks/useCommand";
import { describeError, errorMessage, UnexpectedOutput } from "~/rpc/errors";
import { PlaceholderRows, SectionBody, SectionPanel } from "~/shell/SectionPanel";
import { sectionById } from "~/shell/sections";
import type { SectionId, StateChange } from "~/state/eventLog";
import type { Call } from "./calls";
import { OutsideBanner } from "./OutsideBanner";
import { revealControl } from "./panelScroll";
import { SectionScopeContext, useSectionScope, type SectionRead } from "./scope";
import type { Touched } from "./touched";

export function ReadFailure({ error }: { readonly error: unknown }) {
  return error instanceof Error ? (
    <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
  ) : (
    <p className="text-xs text-destructive">{String(error)}</p>
  );
}

export function HeaderAction({
  icon: Icon,
  label,
  call,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly call: Call | undefined;
}) {
  const { session } = useSectionScope();
  const { invokeUnknown, pending } = useCommand(`${session}:header:${label}`);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={call === undefined || pending}
      onClick={() => {
        if (call !== undefined) void invokeUnknown(call.name, call.input, { session });
      }}
    >
      {pending ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" />}
      {label}
    </Button>
  );
}

// A read that the section cannot decode falls back to the generic command forms, so an output
// that drifted never locks a person out of the commands.
export function SectionFrame({
  sectionId,
  session,
  read,
  meta,
  actions,
  children,
}: {
  readonly sectionId: SectionId;
  readonly session: string;
  readonly read: SectionRead<unknown>;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  const { confirmed, failure, output } = read;
  const scope = useMemo(() => ({ session, confirmed }), [session, confirmed]);
  if (failure instanceof UnexpectedOutput) {
    return (
      <GenericSection
        sectionId={sectionId}
        session={session}
        notice={`${failure.command} returned something this panel cannot read, so every command is shown as a form. ${failure.detail}`}
      />
    );
  }
  return (
    <SectionScopeContext value={scope}>
      <SectionPanel
        title={sectionById(sectionId)?.label ?? sectionId}
        meta={meta}
        actions={output === undefined ? undefined : actions}
      >
        {failure !== undefined ? (
          <SectionBody>
            <div className="p-3">
              <ReadFailure error={failure} />
            </div>
          </SectionBody>
        ) : output === undefined ? (
          <SectionBody>
            <PlaceholderRows count={14} />
          </SectionBody>
        ) : (
          children
        )}
      </SectionPanel>
    </SectionScopeContext>
  );
}

const revealNow = (reveal: () => void) => reveal();

export function SectionControls({
  root: given,
  outside,
  touched,
  names,
  onReveal = revealNow,
  children,
}: {
  readonly root?: RefObject<HTMLDivElement | null>;
  readonly outside: StateChange | undefined;
  readonly touched: Touched;
  readonly names: ReadonlyArray<string>;
  /** Brings the control's tab or side on screen, then calls `reveal`. */
  readonly onReveal?: (reveal: () => void, key: string) => void;
  readonly children: ReactNode;
}) {
  const own = useRef<HTMLDivElement>(null);
  const root = given ?? own;
  const [first] = touched.latest;
  return (
    <SectionBody
      banner={
        <OutsideBanner
          change={outside}
          names={names}
          onShow={
            first === undefined
              ? undefined
              : () => onReveal(() => revealControl(root.current, first), first)
          }
        />
      }
    >
      <div ref={root} className="flex flex-col">
        {children}
      </div>
    </SectionBody>
  );
}
