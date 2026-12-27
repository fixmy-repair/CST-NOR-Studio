import spec from './search-query.json';
import settings from './search-settings.json';
import type { ResearchSession } from './d1-workspace';
import type { ResearchHit, ResearchSearch } from './search-contract';
const searchSql = spec.sql.join('\n').replace('/* catalog sources */', spec.catalogSources.join('\n'));

export async function searchResearch(db: ResearchSession, search: ResearchSearch, caseSnapshot: string | null, researchSnapshot: string | null) {
  const rows = await db.prepare(searchSql).bind(search.text, search.scope, caseSnapshot, researchSnapshot, settings.resultsPerKind)
    .all<Omit<ResearchHit, 'context'> & { context: string }>();
  return { ...search, hits: rows.results.map(({ context, ...row }) => ({ ...row, context: JSON.parse(context) as ResearchHit['context'] })) };
}
