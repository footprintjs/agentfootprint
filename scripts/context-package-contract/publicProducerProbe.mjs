/** Fixed public-entry specimen; expected versions are admitted independently by the driver. */
export function publicProducerProbe(format) {
  if (!['cjs', 'esm'].includes(format)) throw new TypeError('Unknown public producer format');
  const load = format === 'cjs' ? `
  const { Agent, Parallel, checkInApproved, defineTool, deny, graph } = require('agentfootprint');
  const { MockProvider } = require('agentfootprint/providers');
  const { recordRun, buildRecordingEnvelope } = require('agentfootprint/observe');
  const entries = Object.fromEntries(['agentfootprint', 'agentfootprint/providers', 'agentfootprint/observe'].map((name) => [name, require.resolve(name)]));
` : `
  const [{ Agent, Parallel, checkInApproved, defineTool, deny, graph }, { MockProvider }, { recordRun, buildRecordingEnvelope }] = await Promise.all([
    import('agentfootprint'), import('agentfootprint/providers'), import('agentfootprint/observe'),
  ]);
  const entries = Object.fromEntries(['agentfootprint', 'agentfootprint/providers', 'agentfootprint/observe'].map((name) => [name, import.meta.resolve(name)]));
`;
  return `
async function verifyPublicProducer() {
${load}
  const reply = 'native-public-producer-ok';
  const agent = Agent.create({ provider: new MockProvider({ replies: [reply], thinkingMs: 0, chunkDelayMs: 0 }), model: 'mock' })
    .system('Return the scripted reply.').build();
  const recorder = recordRun(agent);
  try {
    assert.equal(await agent.run({ message: 'Run the local producer specimen.' }), reply);
    const envelope = buildRecordingEnvelope(recorder, { run: { complete: true } });
    assert.equal(envelope.format, 'agentfootprint.recording.v1');
    assert.ok(envelope.recording.events.length > 0);
    assert.notEqual(envelope.recording.snapshot, undefined);
    assert.notEqual(envelope.recording.structure, undefined);
    assert.equal(envelope.run.droppedEvents, 0);
    // A refused child throws inside its output mapper. Check both a linear
    // mount and a best-effort fork, whose healthy sibling must still answer.
    const child = (content) => Agent.create({
      provider: new MockProvider({ replies: [content], thinkingMs: 0, chunkDelayMs: 0 }),
      model: 'mock',
    });
    const blocked = () => child('withheld')
      .act({ output: [{ name: 'policy', onMessage: () => deny('refused answer') }] }).build();
    const single = graph({ nodes: [{ id: 'blocked', runner: blocked() }], edges: [] });
    const fork = Parallel.create()
      .branch('blocked', blocked())
      .branch('healthy', child('allowed').build())
      .mergeOutcomesWithFn((rows) => JSON.stringify(rows))
      .build();
    try {
      await assert.rejects(single.run({ message: 'check' }), /node 'blocked' failed: .*refused answer/);
      const rows = JSON.parse(await fork.run({ message: 'check' }));
      assert.equal(rows.blocked.ok, false);
      assert.match(rows.blocked.error, /refused answer/);
      assert.deepEqual(rows.healthy, { ok: true, value: 'allowed' });
    } finally {
      await Promise.all([single.shutdown(), fork.shutdown()]);
    }
    // An approval for another request must not close the question: newer engines
    // keep a branch that fails after an answer, and would go on without it.
    let refunds = 0;
    const asks = Agent.create({
      provider: new MockProvider({
        replies: [{ toolCalls: [{ id: 't1', name: 'refund', args: {} }] }, 'refunded'],
        thinkingMs: 0, chunkDelayMs: 0,
      }),
      model: 'mock',
    }).tool(defineTool({
      name: 'refund', description: 'Refund', inputSchema: { type: 'object', properties: {} },
      checkIn: 'always', execute: () => { refunds += 1; return 'ok'; },
    })).build();
    const approval = Parallel.create()
      .branch('asks', asks)
      .branch('free', child('free').build())
      .mergeOutcomesWithFn((rows) => JSON.stringify(rows))
      .build();
    try {
      const asked = await approval.run({ message: 'check' });
      const wrong = checkInApproved({ request: { ...asked.checkIn, id: 'another' }, by: 'maya' });
      await assert.rejects(approval.resume(asked.checkpoint, wrong), { code: 'ERR_RESUME_DECISION', reason: 'other-request' });
      assert.equal(refunds, 0);
      const right = checkInApproved({ request: asked.checkIn, by: 'maya' });
      const rows = JSON.parse(await approval.resume(asked.checkpoint, right));
      assert.deepEqual(rows, { asks: { ok: true, value: 'refunded' }, free: { ok: true, value: 'free' } });
      assert.equal(refunds, 1);
    } finally {
      await approval.shutdown();
    }
    process.stdout.write('af-public-producer ' + JSON.stringify({ format: '${format}', producer: envelope.producer, entries }) + '\\n');
  } finally {
    try { recorder.stop(); } finally { await agent.shutdown(); }
  }
}
verifyPublicProducer().catch((error) => { console.error(error); process.exitCode = 1; });
`;
}
