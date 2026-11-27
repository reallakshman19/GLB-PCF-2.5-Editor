import assert from 'node:assert/strict';
import fs from 'node:fs';

const terminal = fs.readFileSync('macro/macro-terminal.js', 'utf8');
const terminalUi = fs.readFileSync('macro/macro-terminal-ui.js', 'utf8');
const terminalCombined = terminal + '\n' + terminalUi;
const library = fs.readFileSync('macro/macro-script-library.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

function mustContain(source, text, label = text) {
  assert.ok(source.includes(text), `Missing ${label}`);
}

[
  'filterMacroScriptLibrary',
  'formatMacroScriptLibraryOptionLabel',
  'macro-script-library-filter',
  'let scriptLibraryFilterQuery =',
  'const getFilteredScriptLibrary =',
  'const getScriptLibraryFilter =',
  'function setScriptLibraryFilter(query = \'\')',
  'el.scriptLibraryFilter.addEventListener',
  'getFilteredScriptLibrary,',
].forEach((text) => mustContain(terminalCombined, text, `terminal ${text}`));

[
  'tokenizeMacroScriptLibraryQuery',
  'macroScriptLibraryEntrySearchText',
  'macroScriptLibraryEntryMatchesQuery',
  'filterMacroScriptLibrary',
  'collectMacroScriptLibraryTags',
  'formatMacroScriptLibraryOptionLabel',
].forEach((text) => mustContain(library, text, `library ${text}`));

[
  'test:macro-script-library-filter',
  'test:macro-terminal-script-library-filter-contract',
  'test:macro-script-library-filter-api-contract',
  'test:slice18',
].forEach((text) => mustContain(pkg, text, `package ${text}`));

console.log('PASS macro-terminal-script-library-filter-contract.smoke.mjs');
