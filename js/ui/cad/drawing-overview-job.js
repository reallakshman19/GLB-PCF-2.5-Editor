import {buildScheduleSummary} from './cad-property-exporter.js';
import {nativeMeasurementUnits} from '../../../formats/dxf/native-units.js';
// Source-backed, revision-scoped aggregate. No export rows are retained.
// Each work slice is bounded; a complex single INSERT may still cost more.
export class DrawingOverviewJob {
 constructor(document){
  this.document=document;this.revision=document.revision;this.roots=document.entities.slice();this.cursor=0;
  this.summary={occurrenceCount:0,totalLength:0,totalArea:0,unit:nativeMeasurementUnits(document).unit};
 }
 get current(){return this.document.revision===this.revision;}
 get done(){return this.cursor===this.roots.length;}
 step(maxRoots=32){
  if(!this.current)return false;
  const next=Math.min(this.roots.length,this.cursor+Math.max(1,maxRoots));
  if(next===this.cursor)return this.done;
  const row=buildScheduleSummary(this.roots.slice(this.cursor,next),this.document);
  for(const key of ['occurrenceCount','totalLength','totalArea'])this.summary[key]+=row[key];
  this.cursor=next;return this.done;
 }
}
