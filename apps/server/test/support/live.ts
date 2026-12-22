// What the integration tests need from this machine: the installed assets and Chrome.

/** Why the integration tests cannot run here, or false when they can. */
export async function missingRequirement(): Promise<string | false> {
  if (process.env.EXH_SKIP_INTEGRATION) return 'EXH_SKIP_INTEGRATION is set'
  try {
    const {checkSetup} = await import('../../src/setup.ts')
    if (!(await checkSetup()).ready) return 'character assets are not installed (exh setup)'
    const {launchChrome} = await import('../../src/daemon/chrome.ts')
    await (await launchChrome()).browser.close()
    return false
  } catch (error) {
    return `Chrome or setup is not available: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`
  }
}
