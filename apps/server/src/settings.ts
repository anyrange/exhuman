// Daemon settings from the environment it was started with.
const seconds = (name: string, fallback: number) => {
  const value = Number(process.env[name])
  return process.env[name] !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}

export const settings = () => ({
  /** A session unused for this long is parked on disk; 0 never. */
  sessionIdleSeconds: seconds('EXH_SESSION_IDLE', 30 * 60),
  /** A daemon without sessions or viewers stops after this long; 0 never. */
  idleShutdownSeconds: seconds('EXH_DAEMON_IDLE', 20 * 60),
})
