// Explicit authored engineering benchmark geometry, not certified catalogue values.
const p=(x,y=0,z=0)=>({x,y,z});
const big={size:'80',schedule:'40',odMm:88.9,wallThicknessMm:5.49},small={size:'50',schedule:'40',odMm:60.3,wallThicknessMm:3.91};
const route=(id,a,b,spec=big,fixed=false)=>({id,spec:{...spec,pipelineRef:'PIPE-'+id},nodes:[{id:'a',...a},{id:'b',...b,...(fixed?{fixed:true}:{})}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[]});
const ref=(routeId,nodeId)=>({routeId,nodeId}),link=(id,a,b)=>({id,a,b});
const fitting=(id,type,geometry,ports,attributes={})=>({id,type,geometry:{origin:geometry.ep1??geometry.cp??geometry.origin,...geometry},attributes:{'PIPELINE-REFERENCE':'FIT-'+id,...attributes},metadata:{portRefs:ports}});
const elbow=(id,ep1,ep2,cp,ports)=>fitting(id,'ELBOW',{ep1,ep2,cp,bore:80,odMm:88.9,wallThicknessMm:5.49},ports);
export function industrialNativeModels(){
 const models=[],add=(name,routes,components,connections)=>models.push({name,model:{routes,components,connections,guides:[]}});
 const a=route('A',p(0),p(1000)),b=route('B',p(1089,0,14.3),p(2000,0,14.3),small,true);
 add('eccentric-fixed',[a,b],[fitting('RED','REDUCER-ECCENTRIC',{ep1:p(1000),ep2:p(1089,0,14.3),bore:80,outletBore:50,odMm:88.9,wallThicknessMm:5.49,reducerSmallOdMm:60.3,reducerSmallWallThicknessMm:3.91,reducerAxis:p(1)},{ep1:ref('A','b'),ep2:ref('B','a')})],[]);
 const tA=route('A',p(0),p(900)),tB=route('B',p(1100),p(2000)),tC=route('C',p(1000,100),p(1000,900),small),tD=route('D',p(2200),p(3000)),tE=route('E',p(2100,-100),p(2100,-900));
 add('equal-reducing-tees',[tA,tB,tC,tD,tE],[fitting('T1','TEE',{ep1:p(900),ep2:p(1100),cp:p(1000),bp:p(1000,100),bore:80,branchBore:50,odMm:88.9,wallThicknessMm:5.49,branchOdMm:60.3,branchWallThicknessMm:3.91},{ep1:ref('A','b'),ep2:ref('B','a'),bp:ref('C','a')},{SUBTYPE:'REDUCING'}),fitting('T2','TEE',{ep1:p(2000),ep2:p(2200),cp:p(2100),bp:p(2100,-100),bore:80,branchBore:80,odMm:88.9,wallThicknessMm:5.49,branchOdMm:88.9,branchWallThicknessMm:5.49},{ep1:ref('B','b'),ep2:ref('D','a'),bp:ref('E','a')},{SUBTYPE:'EQUAL'})],[]);
 // Actual four 90-degree elbows separate trimmed straight spans.
 const loop=[route('A',p(100),p(900)),route('B',p(1000,100),p(1000,900)),route('C',p(900,1000),p(100,1000)),route('D',p(0,900),p(0,100))];
 const corners=[p(1000),p(1000,1000),p(0,1000),p(0)],turns=loop.map((r,i)=>{const next=loop[(i+1)%4];return elbow('E'+i,r.nodes[1],next.nodes[0],corners[i],{ep1:ref(r.id,'b'),ep2:ref(next.id,'a')});});
 add('closed-loop',loop,turns,[]);
 // Nodes-only ownership record gives gasket and valve real shared port identities.
 const assembly=[route('A',p(0),p(1000)),route('B',p(1260),p(2000)),{id:'J',spec:{...big},nodes:[{id:'f',...p(1050)},{id:'g',...p(1055)}],segments:[],engineering:[]}];
 add('flange-valve-gasket-blind',assembly,[fitting('F','FLANGE',{ep1:p(1050),ep2:p(1000),bore:80,odMm:88.9,flangeOdMm:190,flangeThicknessMm:22.3,flangeBoreMm:77.92,flangeHubBaseOdMm:108,flangeHubEndOdMm:88.9,flangeHubLengthMm:27.7},{ep1:ref('J','f'),ep2:ref('A','b')}),fitting('G','GASKET',{ep1:p(1050),ep2:p(1055),bore:80,gasketOdMm:120,gasketBoreMm:77.92,gasketThicknessMm:5},{ep1:ref('J','f'),ep2:ref('J','g')},{NAME:'authored gasket'}),fitting('V','VALVE',{ep1:p(1055),ep2:p(1260),bore:80,odMm:88.9,valveBodyOdMm:150,valveBoreMm:77.92,valveEndOdMm:88.9,valveBodyLengthMm:150,valveEndLengthMm:20,valveProfile:'AXISYMMETRIC',faceToFaceMm:205},{ep1:ref('J','g'),ep2:ref('B','a')}),fitting('BL','BLIND-FLANGE',{ep1:p(2000),ep2:p(2022.3),bore:80,flangeOdMm:190,flangeThicknessMm:22.3},{ep1:ref('B','b')},{'ENGINEERING-CLOSURE':'BLIND_INLET'})],[]);
 const sA=route('A',p(0),p(1000)),sB=route('B',p(1000),p(1000,0,1000),big,true),sC=route('C',p(1000,0,1000),p(2000,0,1000),big,true);
 add('multi-route-support',[sA,sB,sC],[fitting('S','SUPPORT',{origin:p(500),supportProfile:'BOX_ASSEMBLY',supportAssemblySections:'0,0,-10,200,100,20;0,0,-50,40,40,100',supportPlateAzimuthDeg:0},{},{NAME:'fixed support'})],[link('L1',ref('A','b'),ref('B','a')),link('L2',ref('B','b'),ref('C','a'))]);
 add('coincident-disconnected',[route('A',p(0),p(1000)),route('B',p(1000),p(2000)),route('C',p(1000),p(1000,1000))],[],[]);
 return models;
}
