**Walker** — `owner.ts` wires the existing chart parts in their original construction order.

chartDependencies.ts assembles the existing conditional mounts for either chart shape. chart.test.ts checks stable native spec identity and execution across all three modes.

`outputPolicy.ts` resolves draft holding and output governance from the chart configuration. The owner wires these flags into the streaming and final stages. The operational prose tests exercise all three modes.
