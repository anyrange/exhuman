import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { Separator } from "~/components/ui/separator";
import { cn } from "~/lib/utils";
import { daemonStatusAtom, setupStatusAtom } from "~/state/daemon";
import { connectionAtom } from "~/state/events";
import { BACKEND } from "~/state/runtime";

const CONNECTION = {
  connected: { label: "Connected", dot: "bg-success" },
  connecting: { label: "Connecting", dot: "bg-warning" },
  offline: { label: "Offline", dot: "bg-destructive" },
} as const;

function Line({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate font-mono text-2xs">{children}</dd>
    </div>
  );
}

const uptime = (seconds: number | undefined) => {
  if (seconds === undefined) return "—";
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export function StatusMenu() {
  const connection = useAtomValue(connectionAtom);
  const status = useAtomValue(daemonStatusAtom);
  const setup = useAtomValue(setupStatusAtom);
  const backend = BACKEND;
  const daemon = AsyncResult.isSuccess(status) ? status.value : undefined;
  const assets = AsyncResult.isSuccess(setup) ? setup.value : undefined;
  const gpu = daemon?.gpu !== undefined && "gpuMode" in daemon.gpu ? daemon.gpu : undefined;
  const missing = assets?.groups.filter((group) => !group.ready) ?? [];
  const state = CONNECTION[connection];
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="gap-2" />}>
        <span className={cn("size-1.5 rounded-full", state.dot)} />
        <span>{state.label}</span>
        {gpu !== undefined ? (
          <span className="font-mono text-2xs text-muted-foreground">{gpu.gpuMode}</span>
        ) : null}
        {assets !== undefined && !assets.ready ? (
          <span className="text-2xs text-warning">setup needed</span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-2.5">
        <dl className="flex flex-col gap-1 text-xs">
          <Line label="Connection">{state.label}</Line>
          <Line label="Backend">
            {backend._tag === "fake" ? "in-browser fake daemon" : backend.url}
          </Line>
          {backend._tag === "socket" ? <Line label="Encoding">{backend.serialization}</Line> : null}
        </dl>
        <Separator />
        <dl className="flex flex-col gap-1 text-xs">
          <Line label="Daemon">
            {daemon === undefined
              ? "—"
              : `pid ${daemon.pid}${daemon.version !== undefined ? `, v${daemon.version}` : ""}`}
          </Line>
          <Line label="Uptime">{uptime(daemon?.uptimeSeconds)}</Line>
          <Line label="GPU">
            {gpu === undefined
              ? daemon?.gpu !== undefined && "error" in daemon.gpu
                ? daemon.gpu.error
                : "—"
              : `${gpu.gpuMode}, ${gpu.renderer}`}
          </Line>
          <Line label="Engine">
            {daemon?.engine?.renderer ?? daemon?.engine?.url ?? "not started"}
          </Line>
          <Line label="Viewers">{daemon?.viewers ?? 0}</Line>
        </dl>
        <Separator />
        <dl className="flex flex-col gap-1 text-xs">
          <Line label="Assets">
            {assets === undefined
              ? "—"
              : assets.ready
                ? `ready in ${assets.root}`
                : `${missing.length} groups missing`}
          </Line>
          {missing.map((group) => (
            <Line key={group.id} label="">
              {group.title}, {group.missing} files
            </Line>
          ))}
        </dl>
        {assets !== undefined && !assets.ready ? (
          <p className="text-2xs leading-snug text-muted-foreground">
            Run <code className="font-mono">exh setup</code> in a terminal to review the terms and
            install the assets.
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
