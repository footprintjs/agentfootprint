import { flowChart, type TypedScope } from 'footprintjs';
import { Agent } from 'agentfootprint';
import { flowchartAsMemory, type MemoryState } from 'agentfootprint/memory';
import { mock } from 'agentfootprint/providers';

interface Note {
  text: string;
}
const NOTES: Note[] = [{ text: 'refund' }, { text: 'parking' }];
const shared = (text: string, question: string) => Number(question.includes(text));

interface Choice extends MemoryState {
  scores: { note: Note; score: number }[];
  chosen: Note;
}
const score = (scope: TypedScope<Choice>) => {
  const question = scope.messages.at(-1)!.content;
  scope.scores = NOTES.map((note) => ({ note, score: shared(note.text, question) }));
};
const choose = (scope: TypedScope<Choice>) => {
  scope.chosen = scope.scores.reduce((a, b) => (b.score > a.score ? b : a)).note;
};
const handOver = (scope: TypedScope<Choice>) => {
  scope.formatted = [{ role: 'system', content: scope.chosen.text }];
};
const sameWords = flowChart<Choice>('Score every note', score, 'score')
  .addFunction('Choose one', choose, 'choose')
  .addFunction('Hand it over', handOver, 'hand-over')
  .build();

const provider = mock({ reply: 'ok' });
const model = 'offline';
export const agent = Agent.create({ provider, model })
  .system('You answer for the shop.')
  .memory(flowchartAsMemory({ id: 'notes', name: 'same-words', read: sameWords }))
  .build();

// A writer can use the standard fields without knowing the reader's private state.
const write = flowChart<MemoryState>(
  'Keep',
  (scope) => {
    scope.formatted = scope.newMessages;
  },
  'keep',
).build();
flowchartAsMemory({ id: 'both', name: 'same-words', read: sameWords, write });
// @ts-expect-error A run without a declared strategy cannot be compared.
flowchartAsMemory({ id: 'unnamed', read: sameWords });
// @ts-expect-error No chart to run.
flowchartAsMemory({ id: 'notes', name: 'empty' });
