// Compare the camera's actual transform and projection with the last rendered
// frame. OrbitControls.update() is not a reliable idle/dirty signal across
// camera switches and near-pole orthographic presets.
export class EngineeringCameraRevision{
 constructor(){this.camera=null;this.world=new Float64Array(16);this.projection=new Float64Array(16);}
 changed(camera){
  if(!camera||this.camera!==camera)return true;
  camera.updateMatrixWorld();
  const a=camera.matrixWorld.elements,b=camera.projectionMatrix.elements;
  for(let i=0;i<16;i++){
   // Translation must not have a relative-to-global-coordinate deadband.
   // At 1e9 a sub-unit pan is a visible change even though relative error is tiny.
   const translation=i>=12&&i<=14;
   const tolerance=translation?Math.max(1e-9,4*Number.EPSILON*Math.max(Math.abs(a[i]),Math.abs(this.world[i]))):1e-9*Math.max(1,Math.abs(this.world[i]));
   const moved=Math.abs(a[i]-this.world[i])>tolerance;
   if(moved||Math.abs(b[i]-this.projection[i])>1e-10*Math.max(1,Math.abs(this.projection[i])))return true;
  }
  return false;
 }
 capture(camera){
  if(!camera)return;camera.updateMatrixWorld();this.camera=camera;this.world.set(camera.matrixWorld.elements);this.projection.set(camera.projectionMatrix.elements);
 }
 invalidate(){this.camera=null;}
}
