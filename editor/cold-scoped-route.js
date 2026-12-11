import {routeRecords,connectionRecords,componentRecords} from '../core/engineering/network-record-index.js';
import {authorityRecordCount} from '../runtime/engineering/authority-hydration.js';
import {RUNTIME_SETTINGS} from '../core/engineering/runtime-settings.js';
import {CommandTypes} from './command-types.js';
// Pure route preparation, not a second durable writer. Connected edits
// retain full authority, and explicit foreground initialization is preserved.
const local=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_STRETCH,CommandTypes.SET_ENGINEERING_PROPERTY,CommandTypes.ROUTE_SPLIT_SEGMENT]);
export function coldScopedRoute(state,authority,operation,settings,networkEdit){
 if(!authority||operation.kind!=='route'||authority.pending?.operation||authority.pending&&!authority.pending.background||authority.worker&&!authority.pending)return null;
 const commands=operation.commands||[],id=commands[0]?.payload?.routeId;
 if(!id||!commands.every(c=>local.has(c.type)&&c.payload?.routeId===id)||networkEdit(commands))return null;
 const threshold=settings?.coldScopedModelRecords??RUNTIME_SETTINGS.coldScopedModelRecords.initial,max=settings?.coldScopedRouteRecords??RUNTIME_SETTINGS.coldScopedRouteRecords.initial;
 if(!threshold)return null;
 const modelRecords=authorityRecordCount(state);if(modelRecords<threshold)return null;
 const route=routeRecords(state.model.routes).get(id),count=(route?.nodes?.length||0)+(route?.segments?.length||0)+(route?.engineering?.length||0);
 // Split is route-local only when no external endpoint or fitting ownership
 // can be affected. Connected geometry stays on the full authority path.
 if(commands.some(c=>c.type===CommandTypes.ROUTE_SPLIT_SEGMENT)&&(connectionRecords(state.model.connections).has(id)||componentRecords(state.model.components).protection.has(id)))return null;
 return route&&count<=max?{modelRecords,routeRecords:count}:null;
}
