// Shared report layout. Data and commands remain owned by each engineering tool.
export function engineeringTableViewport(table,label){
 const viewport=document.createElement('div');viewport.className='engineering-table-viewport';viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label',label);viewport.append(table);return viewport;
}
export function engineeringDisclosure(title,content){
 const details=document.createElement('details'),summary=document.createElement('summary');details.className='engineering-disclosure';summary.textContent=title;details.append(summary,content);return details;
}
