export const APP_NAME='2.5D Editor';
export const APP_STORAGE_KEYS=Object.freeze({theme:'editor-25d-theme',masterdb:'editor-25d-masterdb-v1',macros:'editor-25d:macro-script-library:v1'});
// Compatibility-only storage keys for existing user data. Never displayed.
const LEGACY_KEYS=Object.freeze({[APP_STORAGE_KEYS.theme]:'glb-pcf-editor-theme',[APP_STORAGE_KEYS.masterdb]:'glb-pcf-editor-masterdb-v1',[APP_STORAGE_KEYS.macros]:'glb-pcf-editor:macro-script-library:v1'});
export function readBrandStorage(storage,key){
 const current=storage.getItem(key);if(current!==null&&current!==undefined)return current;
 const oldKey=LEGACY_KEYS[key];if(!oldKey)return current;
 const old=storage.getItem(oldKey);if(old!==null&&old!==undefined)try{storage.setItem(key,old);}catch{}return old;
}
