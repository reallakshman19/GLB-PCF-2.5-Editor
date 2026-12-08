import {componentOutsideDiameter} from '../../core/engineering/physical-dimensions.js';
// Visual layer only: jacket shell is derived from authored OD and insulation
// thickness. Nominal bore and insulation labels are never used as dimensions.
export function insulationComponent(c){
 const od=componentOutsideDiameter(c),raw=c.attributes?.['INSULATION-THICKNESS'],t=raw==null||raw===''?NaN:Number(raw);
 if(c.type!=='PIPE'||od===null||!Number.isFinite(t)||t<=0)return null;
 return {...c,geometry:{...c.geometry,odMm:od+2*t,wallThicknessMm:t}};
}
export function pipeBatchOptions(theme,settings){const policy=settings?.get();return {theme,capacity:policy?.pipeInstanceCapacity??512,cellSize:(policy?.pipeSpatialCellMm??20000)/1000,overviewThresholdPx:policy?.pipeOverviewThresholdPx??1,farThresholdPx:policy?.pipeFarThresholdPx??3,overviewRadialSegments:policy?.pipeOverviewRadialSegments??4,overviewMode:policy?.pipeOverviewMode??1,showInsulation:policy?.showPipeInsulation===1,insulationOpacity:(policy?.insulationOpacityPercent??35)/100};}

export function pipeLineOptions(theme,settings){const policy=settings?.get();return {theme,capacity:policy?.pipeLineCapacity??256,cellSize:(policy?.pipeSpatialCellMm??20000)/1000};}
