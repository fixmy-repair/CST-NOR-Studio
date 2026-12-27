import settings from './search-settings.json';

export type ResearchScope = keyof typeof settings.scopes;
export type ResearchSearch = { text: string; scope: ResearchScope };
export type ResearchHit = {
  id: string;
  kind: Exclude<ResearchScope, 'all'>;
  parentId: string | null;
  title: string;
  matchedField: string;
  context: Record<string, string | null>;
  total: number;
};

export const researchScopes = settings.scopes;
export const maxResearchQueryLength = settings.maxQueryLength;

export function parseResearchSearch(text: string | null, scope: string | null): ResearchSearch | undefined {
  if (text === null && scope === null) return undefined;
  const query = text?.trim() ?? '';
  const selected = scope ?? 'all';
  if (!query || [...query].length > maxResearchQueryLength || /[\u0000-\u001f\u007f]/.test(query) || !Object.hasOwn(researchScopes, selected)) {
    throw new Error(`Enter a research query of up to ${maxResearchQueryLength} characters and select a valid category.`);
  }
  return { text: query, scope: selected as ResearchScope };
}
