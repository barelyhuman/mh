import { rolldown } from 'rolldown'

/** Bundles one entry of an extension into a single module. Anything it cannot resolve is an error. */
export async function buildExtension(input: string, output: string, platform: 'browser' | 'node'): Promise<void> {
  const bundle = await rolldown({
    input,
    platform,
    onLog: (level, log, forward) => {
      if (log.code === 'UNRESOLVED_IMPORT') throw new Error(log.message)
      forward(level, log)
    },
  })
  try {
    await bundle.write({ file: output, format: 'esm', codeSplitting: false })
  } finally {
    await bundle.close()
  }
}
