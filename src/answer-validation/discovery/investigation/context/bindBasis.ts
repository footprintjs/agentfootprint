import { copyJson, ownData } from '../../../../lib/boundedJson.js';
import { named } from '../../policy/contract.js';
import type { FindingRequest } from '../../policy/types.js';
import type { InvestigationBasis, SourceRole, InvestigationSource } from '../types.js';

const kinds: Record<SourceRole, readonly InvestigationSource['kind'][]> = {
  goal: ['user', 'policy'],
  target: ['user', 'history', 'policy', 'result'],
  coverage: ['user', 'policy'],
  order: ['policy'],
  lead: ['user', 'history', 'policy', 'result', 'note', 'assumption'],
};
const roles = Object.keys(kinds) as SourceRole[];
const requiredRoles: SourceRole[] = ['goal', 'target', 'coverage'];

/** Host applicability and the model's citation are distinct. Only the
 * authorized request defines scope. Roles never expand it. */
export function bindBasis(
  request: FindingRequest,
  input: InvestigationBasis,
): InvestigationBasis | undefined {
  try {
    const value = copyJson(input, 32_768, true, 5) as InvestigationBasis;
    ownData(value, ['factId', 'revision', 'call', 'sources', 'proposal']);
    const { call, factId, revision, sources, proposal } = value;
    if (
      !named(call) ||
      factId !== request.id ||
      revision !== request.revision ||
      !Array.isArray(sources) ||
      sources.length > 32
    )
      return;
    const ids = new Map<string, InvestigationSource>();
    for (const src of sources as readonly InvestigationSource[]) {
      ownData(src, ['id', 'occurrence', 'kind', 'role', 'active', 'supplied']);
      if (
        !named(src.id) ||
        !named(src.occurrence) ||
        ids.has(src.id) ||
        typeof src.role !== 'string' ||
        !Object.hasOwn(kinds, src.role) ||
        !kinds[src.role].includes(src.kind) ||
        typeof src.active !== 'boolean' ||
        typeof src.supplied !== 'boolean'
      )
        return;
      ids.set(src.id, src);
    }
    if (proposal !== undefined) {
      ownData(proposal, ['call', 'citations']);
      ownData(proposal.citations, roles);
      if (proposal.call !== call) return;
      for (const [role, id] of Object.entries(proposal.citations)) {
        const source = ids.get(id);
        if (!source?.supplied || !source.active || source.role !== role) return;
      }
    }
    for (const role of requiredRoles) {
      const candidates = sources.filter((s) => s.active && s.role === role);
      if (
        !candidates.length ||
        (role === 'target' && new Set(candidates.map((c) => c.occurrence)).size !== 1)
      )
        return;
      if (proposal && !Object.hasOwn(proposal.citations, role)) return;
    }
    return value;
  } catch {
    return;
  }
}
