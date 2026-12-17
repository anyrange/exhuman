// Holds the machine's GPU lock for the whole integration run, so it never shares the GPU with
// a golden run, a benchmark or another worktree's tests.
import {acquireGpuLock} from '../../../../scripts/lib/gpu-lock.ts'

export default () => acquireGpuLock('integration tests')
