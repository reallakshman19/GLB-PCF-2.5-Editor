import {createCommand,CommandTypes} from '../editor/command-types.js';
import {recordPositions} from '../editor/fixed-collection-change.js';
import {registerEngineeringAttachmentMacros} from './macro-engineering-attachments.js';
import {registerEngineeringDimensionMacros} from './macro-engineering-dimensions.js';
import {registerConnectedEngineeringMacros} from './macro-connected-engineering.js';
import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
import {
  registerBuiltinCommands,
  getCommandHandler,
  listRegisteredCommandNames,
} from './macro-commands.js';
import { registerMacroRouteAutoFitCommands } from './macro-route-auto-fit-commands.js';
import { registerMacroRouteBreakSupportCommands } from './macro-route-break-support-commands.js';
import { registerMacroRouteFlangeCommands } from './macro-route-flange-commands.js';
import { registerCadMacroCommands } from './macro-cad-bridge.js';
import {
  appendMacroScriptResult,
  createMacroScriptReport,
  finalizeMacroScriptReport,
  normalizeMacroScriptError,
  splitMacroScript,
  stripMacroComments,
} from './macro-script-report.js';
import { createMacroScriptLintReport } from './macro-script-lint.js';

let _bootstrapped = false;

function ensureBuiltins() {
  if (_bootstrapped) return;
  registerBuiltinCommands();
  registerMacroRouteAutoFitCommands(getCommandHandler.register);
  registerMacroRouteBreakSupportCommands(getCommandHandler.register);
  registerMacroRouteFlangeCommands(getCommandHandler.register);
  registerEngineeringAttachmentMacros(getCommandHandler.register);
  registerEngineeringDimensionMacros(getCommandHandler.register);
  registerConnectedEngineeringMacros(getCommandHandler.register);
  registerCadMacroCommands(getCommandHandler.register, getCommandHandler);
  _bootstrapped = true;
}

export function registerCommand(name, handler) {
  ensureBuiltins();
  return getCommandHandler.register(name, handler);
}

export function listMacroCommands() {
  ensureBuiltins();
  return listRegisteredCommandNames();
}

export function lintMacroScript(script, options = {}) {
  ensureBuiltins();

  return createMacroScriptLintReport(script, {
    sourceName: options.sourceName || 'macro-engine-lint',
    generatedAt: options.generatedAt,
    knownCommands: options.knownCommands || listRegisteredCommandNames(),
    enforceKnownCommands: options.enforceKnownCommands !== false,
  });
}

export function tokenize(line) {
  const cleaned = stripComments(line).trim();
  if (!cleaned) return [];
  const re = /"[^"]*"|\S+/g;
  return [...cleaned.matchAll(re)].map(m => m[0].replace(/^"|"$/g, ''));
}

export function executeMacro(line, context) {
  ensureBuiltins();
  const tokens = tokenize(line);
  if (!tokens.length) return null;
  const cmd = tokens[0].toUpperCase();
  const handler = getCommandHandler(cmd);
  if (!handler) throw new Error(`Unknown command: ${cmd}`);
  return handler(tokens.slice(1), context || {});
}

export function executeMacroScriptReport(script, context, options = {}) {
  ensureBuiltins();

  const executableLines = splitMacroScript(script);
  const stopOnError = options.stopOnError !== false;
  const throwOnError = options.throwOnError === true;

  const report = createMacroScriptReport({
    sourceName: options.sourceName || 'macro-script',
    stopOnError,
    startedAt: options.startedAt,
  });

  report.linesTotal = executableLines.length;

  for (const entry of executableLines) {
    try {
      const result = executeMacro(entry.command, context || {});
      appendMacroScriptResult(report, {
        ok: true,
        line: entry.line,
        lineNo: entry.lineNo,
        command: entry.command,
        raw: entry.raw,
        result,
      });
    } catch (err) {
      appendMacroScriptResult(report, {
        ok: false,
        line: entry.line,
        lineNo: entry.lineNo,
        command: entry.command,
        raw: entry.raw,
        error: normalizeMacroScriptError(err),
      });

      if (stopOnError) break;
    }
  }

  finalizeMacroScriptReport(report, {
    linesTotal: executableLines.length,
    finishedAt: options.finishedAt,
  });

  if (throwOnError && !report.ok) {
    const firstFailure = report.results.find((item) => !item.ok);
    const err = new Error(firstFailure?.error?.message || 'Macro script failed');
    err.report = report;
    throw err;
  }

  return report;
}

export function executeMacroScript(script, context) {
  const report = executeMacroScriptReport(script, context, {
    stopOnError: true,
    throwOnError: true,
  });

  return report.results;
}

export function stripComments(line) {
  return stripMacroComments(line);
}

// Ordered async entry point used by the live terminal. Legacy callers retain
// the synchronous API; only explicitly migrated route commands await workers.
// Direct callers and scripts share one ordered session, just like the terminal.
const macroSessions=new WeakMap();
function orderedMacro(context,task){
 const prior=macroSessions.get(context),result=prior?prior.then(task,task):task(),tail=result.then(()=>{},()=>{});
 macroSessions.set(context,tail);tail.then(()=>{if(macroSessions.get(context)===tail)macroSessions.delete(context);});return result;
}
export function executeMacroAsync(line,context={}){return orderedMacro(context,()=>executeMacroInContext(line,context));}
async function executeMacroInContext(line,context){
 const previous=context[ASYNC_ROUTE_CONTEXT],engineBefore=context.getRouteEngine?.(),modelBefore=engineBefore?.getState().model;
 const sessionBefore={lastPoint:context.lastPoint,lastEntities:context.lastEntities,activeRouteId:context.activeRouteId,macroActiveRouteId:context.macroActiveRouteId,routeState:context.routeState?{...context.routeState,createdIds:context.routeState.createdIds.slice()}:context.routeState};
 context[ASYNC_ROUTE_CONTEXT]=true;
 try{
  const result=await executeMacro(line,context),engine=context.getRouteEngine?.(),components=result?.comps||(result?.comp?[result.comp]:[]);
  if(!components.length||!engine?.executeAsync)return result;
  // Preserve the exact authored records (including text, guides and source
  // geometry). They belong to the project, not the imported reference layer.
  const existing=recordPositions(engine.getInlineComponents()),ids=new Set(),aliases=new Map();
  const authored=components.map(c=>{
   let id=c.id;while(existing.has(id)||ids.has(id))id=c.id+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());ids.add(id);aliases.set(c.id,id);return id===c.id?c:{...c,id};
  });
  const committed=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:authored},{source:'macro-authored'}));
  if(!committed)throw Error('Macro component transaction cancelled');
  if(context.lastEntities)context.lastEntities=context.lastEntities.map(c=>aliases.has(c.id)?{...c,id:aliases.get(c.id)}:c);
  if(context.routeState?.createdIds)context.routeState.createdIds=context.routeState.createdIds.map(id=>aliases.get(id)||id);
  return {...result,comps:authored,...(result.comp?{comp:authored[0]}:{}),committedToEngineering:true};
 }catch(error){
  // A rejected pre-commit command must not advance the terminal session.
  if(engineBefore&&engineBefore.getState().model===modelBefore)Object.assign(context,sessionBefore);throw error;
 }
 finally{if(previous===undefined)delete context[ASYNC_ROUTE_CONTEXT];else context[ASYNC_ROUTE_CONTEXT]=previous;}
}
export function executeMacroScriptReportAsync(script,context={},options={}){return orderedMacro(context,()=>executeMacroScriptInContext(script,context,options));}
async function executeMacroScriptInContext(script,context,options){
 const entries=splitMacroScript(script),report=createMacroScriptReport(options);
 report.linesTotal=entries.length;
 for(const entry of entries){
  let item;
  try{item={...entry,ok:true,result:await executeMacroInContext(entry.command,context)};}
  catch(e){item={...entry,ok:false,error:normalizeMacroScriptError(e)};}
  appendMacroScriptResult(report,item);
  // Result application must precede subsequent commands that consume the
  // component list or route context.
  await options.onResult?.(item);
  if(!item.ok&&report.stopOnError)break;
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 finalizeMacroScriptReport(report,{linesTotal:entries.length,finishedAt:options.finishedAt});
 if(options.throwOnError&&!report.ok){const e=Error(report.results.find(r=>!r.ok)?.error?.message||'Macro script failed');e.report=report;throw e;}
 return report;
}
