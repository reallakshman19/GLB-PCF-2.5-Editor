// Exact NPS syntax equivalence; never convert a bare DN into inches.
export function canonicalNps(value){
 const s=String(value??'').trim().toUpperCase().replace(/^NPS\s*/,'').replace(/"$/,'').trim();
 const m=s.match(/^(?:(\d+)[ +\-])?(\d+)\/(\d+)$/);
 if(m){const whole=Number(m[1]??0),n=Number(m[2]),d=Number(m[3]);if(!Number.isSafeInteger(whole)||!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||d<=0)return '';const g=(a,b)=>b?g(b,a%b):a;const w=whole+Math.floor(n/d),rem=n%d;if(!rem)return String(w);const k=g(rem,d);return w+'+'+rem/k+'/'+d/k;}
 return /^\d+(?:\.\d+)?$/.test(s)&&Number.isFinite(Number(s))?String(Number(s)):'';
}
