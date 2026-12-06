'use strict';
// Links are scoped to a document and, for IDEF0, to a path of parent functions.
const traceStates=['Черновик','На согласовании','Согласовано','Реализовано'];
const traceKey=link=>JSON.stringify([link.docId,link.path,link.elementId]);
function receiveRequirements(rows,documentMap,existing,makeId){
  if(!Array.isArray(rows))throw Error('Некорректный реестр требований');
  const seen=new Set(),codes=new Set(existing.map(r=>r.code.toLowerCase()));
  const valid=s=>typeof s==='string' && s.trim().length>0;
  return rows.map(r=>{
    if(!r||!valid(r.id)||seen.has(r.id)||!valid(r.code)||!valid(r.title)||!traceStates.includes(r.state)||
      typeof r.acceptance!=='string'||!Array.isArray(r.links))throw Error('Некорректное требование');
    seen.add(r.id);
    const base=r.code.trim();let code=base,suffix=2;
    while(codes.has(code.toLowerCase()))code=base+'-'+suffix++;
    codes.add(code.toLowerCase());
    const links=r.links.map(l=>{
      if(!l||!documentMap.has(l.docId)||!valid(l.elementId)||!Array.isArray(l.path)||!l.path.every(valid))
        throw Error('Некорректная ссылка требования '+base);
      return {docId:documentMap.get(l.docId),path:[...l.path],elementId:l.elementId};
    });
    if(new Set(links.map(traceKey)).size!==links.length)throw Error('Повторяющаяся ссылка '+base);
    return {id:makeId(),code,title:r.title.trim(),acceptance:r.acceptance,state:r.state,links};
  });
}
function traceCsv(rows){
  const quote=value=>{
    let s=String(value??'');
    if(/^\s*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+rows.map(row=>row.map(quote).join(';')).join('\r\n')+'\r\n';
}
if(typeof module!=='undefined')module.exports={traceStates,traceKey,receiveRequirements,traceCsv};
