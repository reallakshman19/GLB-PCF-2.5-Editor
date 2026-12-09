// Fixed radix storage layout, not an operational resource limit. Local edits
// copy only the leaf pages containing changed records and the page directory.
const SHIFT=8,SIZE=1<<SHIFT,MASK=SIZE-1;
export class ProjectionRecords{
 constructor(length,pages,changedPages=0,count=0){this.length=length;this.pages=pages;this.changedPages=changedPages;this.count=count;}
 static build(length,read){
  const pages=new Array(Math.ceil(length/SIZE));let count=0;
  for(let i=0;i<length;i++){const value=read(i);if(value!=null){(pages[i>>SHIFT]||=new Array(Math.min(SIZE,length-((i>>SHIFT)<<SHIFT))))[i&MASK]=value;count++;}}
  return new ProjectionRecords(length,pages,pages.filter(Boolean).length,count);
 }
 get(i){return this.pages[i>>SHIFT]?.[i&MASK];}
 withChanges(changes){
  if(!changes.length)return this;
  const pages=this.pages.slice(),copied=new Set();let count=this.count;
  for(const [i,value] of changes){
   if(!Number.isInteger(i)||i<0||i>=this.length)throw Error('Invalid projection record index');
   const page=i>>SHIFT;
   if(!copied.has(page)){pages[page]=pages[page]?.slice()||new Array(Math.min(SIZE,this.length-(page<<SHIFT)));copied.add(page);}
   count+=Number(value!=null)-Number(pages[page][i&MASK]!=null);
   pages[page][i&MASK]=value??undefined;
  }
  for(const page of copied)if(!pages[page].some(v=>v!=null))delete pages[page];
  return new ProjectionRecords(this.length,pages,copied.size,count);
 }
 append(length,read){
  if(length<this.length)throw Error('Cannot shrink appended projection');if(length===this.length)return this;
  const pages=this.pages.slice(),copied=new Set();let count=this.count;for(let i=this.length;i<length;i++){const page=i>>SHIFT;if(!copied.has(page)){pages[page]=pages[page]?.slice()||[];copied.add(page);}const value=read(i);if(value!=null){pages[page][i&MASK]=value;count++;}}return new ProjectionRecords(length,pages,copied.size,count);
 }
 *[Symbol.iterator](){for(const page of this.pages)if(page)for(const value of page)if(value!=null)yield value;}
}
