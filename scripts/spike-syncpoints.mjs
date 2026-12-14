// Spike check 5: what does MidiFileGenerator.generateSyncPoints return for a score with a
// repeat? Run with: npm run spike:syncpoints
import * as alphaTab from '@coderline/alphatab'

// Bars 1-2 repeat once, then bars 3 and 4 play. Playback order: 1, 2, 1, 2, 3, 4 (six bar occurrences).
const TEX = `
\\title "repeat spike"
\\tempo 120
.
\\ts 4 4
\\ro 3.3.1 | \\rc 2 3.3.1 | 3.3.1 | 3.3.1
`

function loadScore() {
  const importer = new alphaTab.importer.AlphaTexImporter()
  importer.initFromString(TEX, new alphaTab.Settings())
  return importer.readScore()
}

function show(label, points) {
  console.log(`\n${label} (${points.length} entries)`)
  console.table(
    points.map((p, i) => ({
      '#': i,
      masterBarIndex: p.masterBarIndex,
      masterBarOccurence: p.masterBarOccurence,
      synthTick: p.synthTick,
      synthTime: p.synthTime,
      syncTime: p.syncTime,
      synthBpm: p.synthBpm,
      syncBpm: p.syncBpm
    }))
  )
}

const score = loadScore()
console.log(`bars in score: ${score.masterBars.length} (indexes 0-${score.masterBars.length - 1})`)
console.log('repeat flags per bar:', score.masterBars.map((b) => `${b.index}${b.isRepeatStart ? ' start' : ''}${b.isRepeatEnd ? ` end x${b.repeatCount}` : ''}`).join(' | '))

show('A. generateSyncPoints(score, true), no sync points on the score', alphaTab.midi.MidiFileGenerator.generateSyncPoints(score, true))
show('B. generateSyncPoints(score, false), no sync points on the score', alphaTab.midi.MidiFileGenerator.generateSyncPoints(score, false))

// Simulate a recording where each bar takes 2100 ms (tab says 2000 ms) and give the score
// one flat sync point per bar occurrence, listed in playback order.
const occurrences = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [3, 0]]
score.applyFlatSyncPoints(
  occurrences.map(([barIndex, barOccurence], i) => ({ barIndex, barOccurence, barPosition: 0, millisecondOffset: i * 2100 }))
)
console.log('\nflat sync points applied (barIndex/occurrence -> ms):', occurrences.map(([b, o], i) => `${b}/${o}->${i * 2100}`).join(', '))
show('C. generateSyncPoints(score, false), one flat sync point per bar occurrence', alphaTab.midi.MidiFileGenerator.generateSyncPoints(score, false))
console.log('\nexportFlatSyncPoints() order (stored per bar, not per playback):')
console.table(score.exportFlatSyncPoints())

// A tempo change in bar 2: createNew=true adds an entry for it, which is how the test bench seeds
// its sync points.
const tempoImporter = new alphaTab.importer.AlphaTexImporter()
tempoImporter.initFromString('\\tempo 120 . 3.3.4 3.3.4 | 3.3.4 {tempo 90} 3.3.4 3.3.4 3.3.4', new alphaTab.Settings())
const tempoScore = tempoImporter.readScore()
show('D. generateSyncPoints(score, true) with a tempo change in bar 2', alphaTab.midi.MidiFileGenerator.generateSyncPoints(tempoScore, true))
console.log(
  'tempo automations on bar 2: ',
  tempoScore.masterBars[1].tempoAutomations.map((a) => `${a.value} bpm @ ratio ${a.ratioPosition}`).join(', ')
)
