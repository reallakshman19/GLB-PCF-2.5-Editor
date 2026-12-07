import {embedEngineeringProject} from '../../formats/gltf/engineering-glb-project.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export async function exportSceneToGLB(input,engineeringState=null) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      input,
      (result) => {
        try{resolve(new Blob([engineeringState?embedEngineeringProject(result,engineeringState):result],{type:'model/gltf-binary'}));}catch(e){reject(e);}
      },
      (error) => reject(error),
      { binary: true, onlyVisible: true, trs: false }
    );
  });
}
