// The only source inputs apart from the caller are immutable public revisions.
// Prerelease manifests exist only in the temporary installation.
export const reader = {
  version: '5.0.0-rc.0',
  integrity: 'sha512-sZfTkVBVcsUMC8yPpGq3POYo9LZtEcxfBhB+M+qvtZFvJROKoh4btSJhYGHBH+1Kyoj1vmFgG7mn7yUZyd2L/g==',
};

export const sources = {
  'footPrint': '6fbf1aced583af280550bf5db0677e32f36c0fbe',
  'foottrailjs': '51ba244ae3a2d0738ea80e2709c3ed244c3d201f',
  'agentfootprint': '1f4d05eec4cf9c5a7f41ebc9d67dc4140b86a3b9',
  'explainable-ui': 'db54f53421fb6bde5389003f6714c734adfd86ac',
  'footprint-story': 'b114c9f8a3762256243d5dfa70277d1f0bbd85f6',
  'storydeck': '1945c7ff01f6a9c9814bf153f52f084b617cccde',
  'footprint-blueprint': '9d1cbb97aa9ee52fbb647bdb88bbd1d227446383',
};

const agent = 'agentfootprint';
const ui = 'explainable-ui';
const story = 'footprint-story';
const build = 'npm run build';
const contract = 'npm run test:contract:foottrace';
export const profiles = {
  agentfootprint: {
    checks: [
      build,
      contract,
      'npm test -- test/trace-toolpack test/recorders/observability/recordingParts --maxWorkers=2',
    ],
  },
  foottrailjs: { checks: [build, 'npm test'] },
  'footprint-docs': { checks: ['npm run types', 'npm test', build, 'npm run example'] },
  'agentfootprint-lens': {
    parents: [agent, ui],
    checks: [build, contract, 'node test/saved-cause/check-reader.mjs', 'npm test -- test/saved-cause --maxWorkers=2'],
  },
  'explainable-ui': {
    checks: [
      build,
      'npm exec --no -- vitest run test/component/TraceViewer.test.tsx test/component/NativeRecordedValues.test.tsx src/recordedValues src/recordedRelationships --maxWorkers=2',
    ],
  },
  'footprint-playground': { parents: [ui], checks: ['npm test -- --maxWorkers=2', build] },
  'footprint-story': { checks: ['node --test test/record.test.js test/mapflow-record-size.test.js'] },
  'footprint-conversation-chart': { checks: ['npm test'] },
  'footprintjs-datapipeline': {
    checks: [
      build,
      'npm test -- test/flows.test.ts test/guarded-trace.test.ts test/trace-compression.test.ts test/repository-history-cause.test.ts test/window-cause.test.ts test/packed-reader-integration.test.ts --maxWorkers=2',
      'npm run example',
    ],
  },
  hcifootprint: {
    parents: [agent, 'foottrailjs'],
    checks: [
      build,
      'npm test -- test/record-bytes.test.ts test/trace.test.ts test/trace-mutable-values.test.ts --maxWorkers=2',
      'npm run verify --workspace live-desk',
      'npm run verify --workspace onboarding-wizard-demo',
    ],
  },
  storydeck: {
    parents: [story],
    checks: [build, 'npm test -- deck/run/engine.test.js deck/run/run.test.js --maxWorkers=2'],
  },
  storyreel: { parents: [story], checks: ['npm run test:temp -- test/record.test.mjs'] },
  vizfootprint: {
    parents: [agent, story, 'storydeck', 'foottrailjs'],
    checks: [
      build,
      'npm run postprepare',
      'npm run typecheck:demo-agent',
      'npm test -- test/agent-routing src/why src/session/view.why.test.ts src/session/why.narrowed.test.ts --maxWorkers=2',
      'npm test -w vizfootprint-studio -- src/workspace src/report src/story --maxWorkers=2',
      'npm test -w vizfootprint-ui -- src/export/recordedPaint.test.ts src/pointer/recordWords.test.ts --maxWorkers=2',
      'npm test -w vizfootprint-vega-lite -- --maxWorkers=2',
    ],
  },
  'footprint-blueprint': {
    pnpm: true,
    checks: ['npm run typecheck', build, 'npm test -- --maxWorkers=2', 'npm run test:release'],
  },
  'smallbusiness-footprint': {
    pnpm: true,
    parents: ['footprint-blueprint'],
    checks: [
      'npm run typecheck',
      build,
      'npm test -- --maxWorkers=2',
      'npm run quickstart:booking',
      'npm run quickstart:publication',
    ],
  },
};
