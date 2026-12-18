// Sets the theme before the first paint. src/lib/theme.ts owns the setting.
try {
  const stored = localStorage.getItem('exh.theme')
  const dark = stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
} catch {}
