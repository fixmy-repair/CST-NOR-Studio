import { bootDiagnostics as layout } from '../generated/error-codes.json';

export function bootSummary(code: string) {
  if (code.replace(/^0x/i,'')===layout.fallback) return {category:null,count:0};
  const match = /^(?:0x)?(808[89])([0-9a-f])([0-9a-f]{3})$/i.exec(code);
  if (!match) return null;
  const category = Number.parseInt(match[2],16);
  const count = Number.parseInt(match[3],16);
  if (category >= layout.categoryCount || count < 1 || count > layout.recordsPerWindow) return null;
  return {category,count};
}
