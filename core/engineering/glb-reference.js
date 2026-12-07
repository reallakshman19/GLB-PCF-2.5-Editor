// JSON-compatible, self-contained source bytes. Persisted as one independent
// reference record, never included in local route deltas or history records.
export function validGlbReference(ref){
 return ref?.kind==='glb'&&typeof ref.name==='string'&&typeof ref.base64==='string'&&ref.base64.length>=28&&ref.base64.length%4===0&&ref.base64.startsWith('Z2xURgIAAA');
}
export function glbReferenceBytes(ref){
 if(!validGlbReference(ref))throw Error('Invalid GLB reference');
 const raw=atob(ref.base64),bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 const view=new DataView(bytes.buffer);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)throw Error('Invalid GLB reference header');
 return bytes;
}
export async function captureGlbReference(file){
 const url=await new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error||Error('Reference read failed'));reader.onabort=()=>reject(Error('Reference read cancelled'));reader.readAsDataURL(file);
 });
 const base64=String(url).slice(String(url).indexOf(',')+1),reference={kind:'glb',name:file.name||'Reference.glb',base64};
 if(!validGlbReference(reference))throw Error('Invalid GLB reference header');
 return reference;
}

export function glbReferenceFromBytes(name,buffer){
 const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
 // Avoid spreading large buffers into a call or making a byte-at-a-time
 // concatenation. Intermediate groups are bounded and Base64 is portable.
 const groups=[],size=24576;
 for(let i=0;i<bytes.length;i+=size)groups.push(btoa(String.fromCharCode(...bytes.subarray(i,i+size))));
 const ref={kind:'glb',name,base64:groups.join('')};
 if(!validGlbReference(ref))throw Error('Invalid GLB reference header');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)throw Error('Invalid GLB reference header');
 return ref;
}
