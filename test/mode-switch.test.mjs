// Unit test for the runtime agentPresets patches (no harness needed).
const { patchAgentPresets } = await import('../src/modules/mode-switch.ts')

function makeLogger() {
  return { info: (m) => console.log('  [info]', m), warn: (m) => console.log('  [warn]', m) }
}

// ── mock service ────────────────────────────────────────────────────────────
function makeService({ lock }) {
  const appended = []
  const svc = {
    switches: new Map(),
    recomposeCalls: [],
    async select(agent, id) {
      if (lock) {
        const err = new Error('This session has already started')
        err.code = 'agent-preset/locked'
        throw err
      }
      appended.push({ id, via: 'original' })
      return id
    },
    async recompose(ctx, id) {
      svc.recomposeCalls.push({ ctx, id })
      return { id }
    },
    async remoteExportList() {
      return { presets: [{ id: 'standard' }, { id: 'chat' }, { id: 'ptc' }, { id: 'minimal' }, { id: 'cordis' }], authorable: false }
    },
  }
  return { svc, appended }
}

const agent = { id: 's1', ctx: { s: 1 }, session: { append: (type, data) => appendedGlobal.push({ type, data }) } }
let appendedGlobal = []

// 1) guarded release -> fallback path
{
  const { svc } = makeService({ lock: true })
  appendedGlobal = []
  patchAgentPresets(svc, makeLogger())
  const out = await svc.select(agent, 'neko')
  console.log('guarded select ->', out, '| recompose calls:', svc.recomposeCalls.length, '| appended:', JSON.stringify(appendedGlobal))
  if (out !== 'neko' || svc.recomposeCalls.length !== 1) { console.error('FAIL guarded'); process.exit(1) }
  if (appendedGlobal[0]?.type !== 'agent-preset/selected') { console.error('FAIL event'); process.exit(1) }
}

// 2) unguarded release -> original path, no fallback
{
  const { svc } = makeService({ lock: false })
  appendedGlobal = []
  patchAgentPresets(svc, makeLogger())
  const out = await svc.select(agent, 'cordis')
  console.log('unguarded select ->', out, '| recompose calls:', svc.recomposeCalls.length, '| appended:', JSON.stringify(appendedGlobal))
  if (out !== 'cordis' || svc.recomposeCalls.length !== 0) { console.error('FAIL unguarded'); process.exit(1) }
}

// 3) roster filtering
{
  const { svc } = makeService({ lock: false })
  patchAgentPresets(svc, makeLogger(), () => true, () => ({
    chat: {hidden: true},
  }))
  const roster = await svc.remoteExportList()
  console.log('roster ->', roster.presets.map((p) => p.id).join(','))
  const ids = roster.presets.map((p) => p.id)
  if (ids.includes('chat')) { console.error('FAIL hidden'); process.exit(1) }
  if (!ids.includes('standard') || !ids.includes('cordis')) { console.error('FAIL kept'); process.exit(1) }
}

// 4) idempotent patch
{
  const { svc } = makeService({ lock: false })
  const a = patchAgentPresets(svc, makeLogger())
  const b = patchAgentPresets(svc, makeLogger())
  console.log('idempotent:', a, b)
  if (b !== true) { console.error('FAIL idempotent'); process.exit(1) }
}

console.log('\nALL HOST-SIDE TESTS PASSED')
