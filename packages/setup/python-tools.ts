// The private Python that converts the character files: which one, from where, and with which packages.
export const uvVersion = '0.12.23'
export const pythonVersion = '3.12.15'

export interface PythonTarget {
  readonly archive: string
  readonly bytes: number
  readonly sha256: string
  /** The requirement list in character-tools/. */
  readonly wheels: string
}

// Astral's published release digests. This uv release also pins the
// SHA-256 of the managed CPython archive for each supported architecture.
export const pythonTargets: Readonly<Record<string, PythonTarget>> = {
  'darwin-arm64': {
    archive: 'uv-aarch64-apple-darwin.tar.gz',
    bytes: 17044217,
    sha256: '50487ae565ccd96e499056b4674d438f4c53170202617b4c759defe0c6a1b544',
    wheels: 'macos-arm64',
  },
  'darwin-x64': {
    archive: 'uv-x86_64-apple-darwin.tar.gz',
    bytes: 21263712,
    sha256: '960da44cb4b73685206ddd250b19e0a117fa41095710c1038f081f5cb613efb4',
    wheels: 'macos-x64',
  },
  'win32-x64': {
    archive: 'uv-x86_64-pc-windows-msvc.zip',
    bytes: 18043715,
    sha256: '75d05de6762778c31ee183398de7dd15093fad0ed90b1f236d8205ea5ec00c90',
    wheels: 'windows-x64',
  },
  'linux-x64': {
    archive: 'uv-x86_64-unknown-linux-gnu.tar.gz',
    bytes: 19906150,
    sha256: '9167d72b3319674b6303c4cbe071854bba13ebdf3d76b1a7cbdc175471fb66d6',
    wheels: 'linux-x64',
  },
}

export const uvUrl = (target: PythonTarget) =>
  'https://github.com/astral-sh/uv/releases/download/' + uvVersion + '/' + target.archive

/** Imports everything the converters need, and fails when a part of it is missing. */
export const probe = [
  'import sys,numpy,scipy,PIL',
  'from PIL import Image,features',
  'from scipy.ndimage import map_coordinates',
  'from scipy.spatial.transform import Rotation',
  'from scipy.cluster.vq import kmeans2',
  'from scipy.interpolate import RBFInterpolator',
  'sys.version_info>=(3,10) and features.check("webp") or sys.exit(1)',
].join('; ')

/**
 * The environment of a conversion that works in `folder`: nothing of the person's own Python
 * configuration, tokens or home. Jobs run one after another and leave the other cores to the editor.
 */
export function conversionEnv(folder: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: folder,
    TMPDIR: folder,
    LANG: 'en_US.UTF-8',
    OPENBLAS_NUM_THREADS: '1',
    VECLIB_MAXIMUM_THREADS: '1',
    MKL_NUM_THREADS: '1',
    OMP_NUM_THREADS: '1',
  }
  if (process.platform === 'win32')
    Object.assign(env, {SystemRoot: process.env.SystemRoot, USERPROFILE: folder, TEMP: folder, TMP: folder})
  return env
}

export const systemFolder = () =>
  process.platform === 'win32' ? (process.env.SystemRoot || 'C:\\Windows') + '\\System32' : '/usr/bin'

/** The environment of uv: no pip index, UV_* override, Python variable, access token or application secret. */
export function installerEnv(work: string, pythonFolder: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    LANG: 'en_US.UTF-8',
    HOME: work,
    TMPDIR: work,
    PATH: systemFolder(),
    UV_NO_CONFIG: '1',
    UV_NO_PROGRESS: '1',
    UV_CACHE_DIR: work + '/cache',
    UV_PYTHON_INSTALL_DIR: pythonFolder,
    UV_HTTP_TIMEOUT: '240',
  }
  if (process.platform === 'win32')
    Object.assign(env, {
      SystemRoot: process.env.SystemRoot || 'C:\\Windows',
      USERPROFILE: work,
      TEMP: work,
      TMP: work,
      LOCALAPPDATA: work,
      APPDATA: work,
    })
  return env
}
