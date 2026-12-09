// JSON-compatible, self-contained source bytes. Persisted as one independent
// reference record, never included in local route deltas or history records.
export function validGlbReference(ref){
 return ref?.kind==='glb'&&typeof ref.name==='string'&&(ref.bytes instanceof ArrayBuffer?validHeader(new Uint8Array(ref.bytes)):typeof ref.base64==='string'&&ref.base64.length>=28&&ref.base64.length%4===0&&ref.base64.startsWith('Z2xURgIAAA'));
}
function validHeader(bytes){if(bytes.byteLength<20)return false;const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return v.getUint32(0,true)===0x46546c67&&v.getUint32(4,true)===2&&v.getUint32(8,true)===bytes.byteLength;}
export function binaryGlbReference(name,buffer){const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);if(!validHeader(bytes))throw Error('Invalid GLB reference header');return {kind:'glb',name,bytes:bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer};}
export function glbReferenceBytes(ref){
 if(!validGlbReference(ref))throw Error('Invalid GLB reference');
 if(ref.bytes instanceof ArrayBuffer)return new Uint8Array(ref.bytes);
 const raw=atob(ref.base64),bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 const view=new DataView(bytes.buffer);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length)throw Error('Invalid GLB reference header');
 return bytes;
}
export async function captureGlbReference(file){return binaryGlbReference(file.name||'Reference.glb',await file.arrayBuffer());}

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

export function portableGlbReference(ref){return ref?.kind==='glb'&&ref.bytes instanceof ArrayBuffer?glbReferenceFromBytes(ref.name,ref.bytes):ref;}
