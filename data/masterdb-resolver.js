import { createResolverResult } from './masterdb-contract.js';
import { normalizeQuery, buildMatchKey } from './masterdb-normalize.js';

function scoreRecord(query, record) {
  let score = 0;
  const warnings = [];
  if (!query.component || query.component !== record.component) return { score: -1, warnings: ['COMPONENT_MISMATCH'] };
  score += 50;
  if (query.subtype && record.subtype === query.subtype) score += 20;
  else if (query.subtype && record.subtype !== query.subtype) warnings.push('SUBTYPE_FALLBACK');
  if (query.size && record.size === query.size) score += 20;
  else if (query.size && record.size !== query.size) warnings.push('SIZE_FALLBACK');
  if (query.rating && record.rating === query.rating) score += 10;
  else if (query.rating && record.rating !== query.rating) warnings.push('RATING_FALLBACK');
  if(query.schedule&&record.schedule===query.schedule)score+=10;
  else if(query.schedule&&record.schedule&&record.schedule!==query.schedule)warnings.push('SCHEDULE_FALLBACK');
  else if(query.schedule&&!record.schedule)warnings.push('SCHEDULE_UNSPECIFIED');
  if(query.smallSchedule){if(record.smallSchedule===query.smallSchedule)score+=10;else warnings.push(record.smallSchedule?'SMALL_SCHEDULE_MISMATCH':'SMALL_SCHEDULE_UNSPECIFIED');}
  if (query.endType && record.endType === query.endType) score += 5;
  else if (query.endType && record.endType !== query.endType) warnings.push('ENDTYPE_FALLBACK');
  if (query.facing && record.facing === query.facing) score += 5;
  else if (query.facing && record.facing !== query.facing) warnings.push('FACING_FALLBACK');
  if(query.materialGrade){const grade=String(record.materialGrade??'').trim().toUpperCase();if(!grade)warnings.push('MATERIAL_GRADE_UNSPECIFIED');else if(grade!==query.materialGrade)warnings.push('MATERIAL_GRADE_MISMATCH');else score+=5;}
  if (query.angle != null && record.angle === query.angle) score += 5;
  else if (query.angle != null && record.angle !== query.angle) warnings.push('ANGLE_FALLBACK');
  if (query.branchSize && record.branchSize === query.branchSize) score += 5;
  else if (query.branchSize && record.branchSize !== query.branchSize) warnings.push('BRANCH_SIZE_FALLBACK');
  return { score, warnings };
}

export function createMasterDbResolver(store) {
  if (!store) throw new Error('Master DB resolver requires a store');

  let indexedRows=null,byComponent=new Map();
  function resolveComponent(query = {}) {
    const normalized = normalizeQuery(query);
    const rows = store.getRows();
    if(rows!==indexedRows){indexedRows=rows;byComponent=new Map();for(const record of rows){if(!byComponent.has(record.component))byComponent.set(record.component,[]);byComponent.get(record.component).push(record);}}
    const ranked = (byComponent.get(normalized.component)||[])
      .map((record) => ({ record, ...scoreRecord(normalized, record) }))
      .filter((row) => row.score >= 0)
      .sort((a, b) => b.score - a.score || String(a.record.component).localeCompare(String(b.record.component)));

    if (!ranked.length) {
      const result = createResolverResult({
        ok: false,
        source: 'manual',
        matchKey: null,
        resolved: null,
        alternatives: [],
        warnings: ['NO_MATCH'],
      });
      store.setLastResolution(result);
      return result;
    }

    // Ranking is a discovery tool only. A requested value absent in a
    // catalogue row is not evidence that the row is dimensionally compatible.
    const exact = ranked.filter(row => row.warnings.length === 0
      && (!query.recordId || row.record.id === query.recordId));
    const identityFields = ['subtype', 'size', 'rating', 'schedule', 'smallSchedule', 'endType', 'facing', 'angle', 'branchSize', 'materialGrade'];
    const complete = row => query.recordId || (normalized.size &&
      identityFields.every(key => key==='smallSchedule'&&!normalized.smallSchedule&&row.record.smallSchedule===row.record.schedule || row.record[key] == null || row.record[key] === ''
        || (key==='materialGrade'?normalized[key]===String(row.record[key]).trim().toUpperCase():normalized[key]===row.record[key])));
    const chosen = exact.length === 1 && complete(exact[0]) ? exact[0] : null;
    const warnings = chosen ? [] : exact.length > 1
      ? ['AMBIGUOUS_MATCH']
      : exact.length === 1 ? ['INCOMPLETE_QUERY']
      : [...new Set([...ranked[0].warnings, 'NO_EXACT_MATCH'])];
    const result = createResolverResult({
      ok: Boolean(chosen),
      source: chosen ? 'master-db' : 'manual',
      matchKey: chosen ? buildMatchKey(chosen.record) : null,
      resolved: chosen ? chosen.record : null,
      // Suggestions remain available for explicit selection/manual modelling.
      alternatives: ranked.filter(row => row !== chosen).slice(0, 3).map(row => row.record),
      warnings,
    });
    store.setLastResolution(result);
    return result;
  }

  return { resolveComponent };
}
