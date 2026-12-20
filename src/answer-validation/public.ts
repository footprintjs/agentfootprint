/** Explicit public answer-checking surface. Implementation helpers stay private. */
export {
  decodeStructuredAnswer,
  compareStructuredAnswers,
  orderedAnswerTuple,
} from './structured/decode.js';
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
export {
  bindActionClaim,
  assessActionAcknowledgment,
  type ActionAcknowledgment,
  type ActionAcknowledgmentInput,
  type ActionClaimBinding,
  type ActionAcknowledgmentField,
  type ActionCorrectionResponse,
} from './correction/index.js';
export type {
  FindingDraft,
  FindingInvestigation,
  FindingReview,
  FindingReviewAttempt,
  FindingReviewRecord,
  FindingReviewReason,
  InvestigationBasis,
  InvestigationSource,
  InvestigationTest,
  InvestigationTrace,
} from './discovery/investigation/types.js';
export { findEvidence } from './discovery/index.js';
export {
  chooseFinder,
  assessFinding,
  type FinderSelection,
  type FinderSpec,
  type FindingAssessment,
  type FindingReason,
  type FindingReceipt,
  type FindingRequest,
} from './discovery/policy/index.js';
export type {
  FindingAction,
  RecoveryChoice,
  RecoveryContext,
  RecoveryDecision,
  RecoveryOverride,
  RecoveryStrategy,
  FindingField,
  FindingGrant,
  FindingHost,
  FindingPlan,
  FindingRead,
  FindingReport,
  FindingStop,
} from './discovery/types.js';
export { readFindingProof } from './discovery/replay/read.js';
export type {
  FindingProofAccess,
  FindingProofHost,
  FindingProofLink,
  FindingProofPin,
  FindingProofReference,
  FindingProofResult,
  FindingProofStep,
  SavedFindingProof,
} from './discovery/replay/types.js';
export {
  OutputSchemaError,
  applyOutputSchema,
  type OutputSchemaParser,
  type OutputSchemaOptions,
  type OutputSchemaStrategy,
} from './outputSchema.js';

export {
  planRequestedFacts,
  type RequestedFactPlan,
  type RequestedFactCatalog,
} from './requestedFacts/fromQuestion.js';
