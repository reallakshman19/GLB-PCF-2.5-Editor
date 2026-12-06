import test from 'node:test';
import assert from 'node:assert/strict';
import {ScaleEntitiesCommand,TrimEntitiesCommand,CompositeCadCommand,MoveEntitiesCommand} from '../../../core/commands/cad/index.js';
import {encodeCommand,decodeCommand} from '../../../runtime/cad/session-command-codec.js';
import {WorkerSessionTransport} from '../../../runtime/cad/session-transport.js';
import {commandIdentity} from '../../../runtime/cad/session-command-identity.js';
test('native command operands survive structured clone and reconstruction',()=>{
 const c=new CompositeCadCommand([new ScaleEntitiesCommand(['a'],{x:1,y:2},{x:2,y:3,z:1}),new TrimEntitiesCommand({entityId:'a',cuttingEdgeIds:['b'],clickPoint:{x:2,y:3}})]);
 const restored=decodeCommand(structuredClone(encodeCommand(c)));assert.equal(commandIdentity(restored),commandIdentity(c));assert.ok(restored.commands[0].snapshots instanceof Map);
});
test('worker transport sends descriptors and transfers defensive input copies',()=>{
 const sent=[],worker={addEventListener(){},removeEventListener(){},postMessage(...args){sent.push(args);},terminate(){}},t=new WorkerSessionTransport(worker),source=Uint8Array.of(1,2,3);
 t.send({type:'OPEN_REQUEST',payload:{source}});assert.notEqual(sent[0][0].payload.source.buffer,source.buffer);assert.equal(sent[0][1][0],sent[0][0].payload.source.buffer);
 t.send({type:'COMMAND_REQUEST',payload:{command:new MoveEntitiesCommand(['a'],1,2)}});assert.equal(sent[1][0].payload.command.type,'MoveEntitiesCommand');assert.equal(typeof sent[1][0].payload.command.execute,'undefined');t.terminate();
});
