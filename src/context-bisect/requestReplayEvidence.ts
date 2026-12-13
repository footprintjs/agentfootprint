interface ReplayTicket {
  readonly id: object;
  readonly identifyRequest: (json: string) => object;
}

// A wrapper must forward the study's exact repetition object. A copied seed
// has no ticket. Closing a repetition also drops its request comparison closure.
const tickets = new WeakMap<object, ReplayTicket | null>();

export function openRequestReplayTicket(
  repetition: object,
  identifyRequest: ReplayTicket['identifyRequest'],
): object {
  const id = {};
  tickets.set(repetition, { id, identifyRequest });
  return id;
}

export function closeRequestReplayTicket(repetition: object): void {
  tickets.set(repetition, null);
}

export function takeRequestReplayTicket(repetition: object): ReplayTicket | undefined {
  const ticket = tickets.get(repetition);
  if (ticket === null) {
    throw new Error('createCapturedRequestReplay: request repetition is spent or closed');
  }
  if (ticket !== undefined) closeRequestReplayTicket(repetition);
  return ticket;
}
