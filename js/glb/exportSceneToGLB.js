import {embedEngineeringProject} from '../../formats/gltf/engineering-glb-project.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export async function exportSceneToGLB(input,engineeringState=null,{encode=null,compact=false,onWarning=()=>{}}={}) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      input,
      async (result) => {
        try{let bytes=result;if(engineeringState){if(encode){const encoded=await encode(result,engineeringState);bytes=encoded.buffer;if(encoded.warning)onWarning(encoded.warning);}else bytes=embedEngineeringProject(result,engineeringState,{compact});}resolve(new Blob([bytes],{type:'model/gltf-binary'}));}catch(e){reject(e);}
      },
      (error) => reject(error),
      { binary: true, onlyVisible: true, trs: false }
    );
  });
}
