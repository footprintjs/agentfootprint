import type { InvocationState } from './invocation.js';
import type { PauseState } from './pause.js';
import type { MiddlewareState } from './middleware.js';
import type { OutputState } from './output.js';
import type { EvidenceState } from './evidence.js';
import type { BudgetState } from './budget.js';
import type { DeliveryState } from './delivery.js';
import type { RoutingState } from './routing.js';
import type { RecordsState } from './records.js';
import type { ScriptState } from './scripts.js';
import type { HonestyState } from './honesty.js';
import type { ChoiceState } from './choice.js';
import type { ConfigurationState } from './configuration.js';
import type { WindowState } from './window.js';
import type { TerminationState } from './termination.js';
import type { ResponseState } from './response.js';

/** Internal stage carriers composed without moving the facade's own declarations. */
export interface AgentStateDomains
  extends InvocationState,
    PauseState,
    MiddlewareState,
    OutputState,
    EvidenceState,
    BudgetState,
    DeliveryState,
    RoutingState,
    RecordsState,
    ScriptState,
    HonestyState,
    ChoiceState,
    ConfigurationState,
    WindowState,
    TerminationState,
    ResponseState {}
