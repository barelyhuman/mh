/** How long ago, as short as a sidebar row needs it. */
export function age(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  const days = Math.floor(minutes / 1440)
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`
}
