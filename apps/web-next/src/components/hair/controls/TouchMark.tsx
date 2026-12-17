export function TouchMark({ tick }: { readonly tick: number | undefined }) {
  return tick === undefined ? null : (
    <span
      key={tick}
      aria-hidden
      className="pointer-events-none absolute inset-0 animate-touched rounded-md"
    />
  );
}

export function ControlError({ message }: { readonly message: string | undefined }) {
  return message === undefined ? null : (
    <p role="alert" className="relative text-2xs leading-snug text-destructive">
      {message}
    </p>
  );
}
