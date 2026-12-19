/** Explicit public answer-checking surface. Implementation helpers stay private. */
export type { VerificationSetup as AnswerVerificationSetup } from './verification/types.js';
export {
  toolFieldVerification,
  type ToolFieldVerificationOptions,
} from './verification/fields/index.js';
export {
  AnswerValidationError,
  type AnswerValidationOptions,
  type AnswerValidationReport,
  type AnswerCheck,
  type AgentCheckName,
  type AnswerEvidenceResolver,
  type AnswerToolCall,
  type AnswerToolCallsView,
  type AnswerValidationContext,
  checkClaimRequirements,
  type ClaimRequirementPolicy,
  type ClaimRequirementAssessment,
} from './index.js';

export {
  explainRequestedFacts,
  renderNegativeClaim,
  type RequestedFactDisplay,
  type RequestedFactExplanation,
  type ExplainRequestedFactsOptions,
  type NegativeClaimDisplay,
  type RenderNegativeClaimOptions,
} from './explanation/index.js';
export {
  assessActionClaim,
  correctActionClaim,
  type ActionClaimInput,
  type ActionClaimAssessment,
  type ActionCorrectionPolicy,
} from './correction/index.js';
export {
  planAnswerVerification,
  type VerificationPlan,
  type VerificationRequest,
  type VerificationCatalog,
} from './verification/planner/index.js';
export {
  observationVerification,
  servedFactVerification,
  type ObservationField,
  type ObservationReceipt,
  type ObservationVerificationOptions,
  type ServedFactVerificationOptions,
} from './verification/observation/index.js';
