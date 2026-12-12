import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Read immutable Git object bytes, not a worktree subject to Windows autocrlf.
export function readAsimFixture(){
 const blob='d6fbe847772b4418305a309a8e0752000729b2f8',bytes=execFileSync('git',['-C','.aa3-upstream','cat-file','blob',blob],{maxBuffer:16*1024*1024});
 const gitHash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(gitHash,blob,'Pinned source Git blob identity');
 const sha256=createHash('sha256').update(bytes).digest('hex');console.log('ASIM_SOURCE '+JSON.stringify({bytes:bytes.length,gitHash,sha256,reportSha256Matches:sha256==='e9a51723444e9490f5dff9c1ff4a5c56191873033d11a289946746ff1072c5da'}));
 return bytes;
}
