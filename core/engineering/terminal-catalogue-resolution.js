import {terminalRouteClassPlan} from './terminal-route-plan.js';
import {catalogueBendFromResolution} from '../../hud/catalogue-corner.js';
// Actual source resolution shared by mounted preview and headless engineering.
export async function resolveTerminalCatalogueBends(plan,options,resolver){
 const classPlan=terminalRouteClassPlan(plan,options),queries=classPlan.queries,bends={},warnings=[...classPlan.warnings];
 if(queries.length)await resolver.prepare('ELBOW');
 for(const q of queries){const hit=resolver.resolveComponent(q),bend=catalogueBendFromResolution(q,hit);bends[q.angle]=bend;if(bend.sourceWarning)warnings.push(bend.sourceWarning);}
 return {queries,bends,warnings};
}
