'use strict';

const viewNav=(()=>{
  const back=[],forward=[];
  const storageKey='mwb.bookmarks.v1';
  let marks=[];
  const matches=(doc,path)=>doc===current&&JSON.stringify(pathIds)===JSON.stringify(path);
  const documentOf=pos=>documents.find(d=>d.id===pos.docId);
  function capture(){
    const selected=designSelection(),first=selected[0];
    const area=visibleArea();
    return {docId:current.id,path:[...pathIds],ids:selected.map(c=>c.id),
      title:String(first?.businessObject?.name||first?.value||first?.id||current.name).split('\n')[0],
      field:first?.notationType==='table'&&$('fields').open&&$('columnRow').value!==''?
        parseTableField($('columnRow').selectedOptions[0].textContent).name:null,
      zoom:modeler?modeler.get('canvas').zoom():diagram.graph.view.scale,
      cx:area.x+area.width/2,cy:area.y+area.height/2};
  }
  function update(){
    for(const [id,stack,label] of [['navBack',back,'Назад'],['navNext',forward,'Вперёд']]){
      const last=stack.at(-1);
      $(id).disabled=!last;
      $(id).title=label+(id==='navBack'?' (Alt + [)':' (Alt + ])')+(last?' · '+last.title:'');
    }
  }
  function push(stack,pos){
    stack.push(pos);
    if(stack.length>100)stack.shift();
  }
  function remember(){
    push(back,capture());
    forward.length=0;
    update();
  }
  function available(pos){
    const doc=documentOf(pos);
    if(!doc)return false;
    let data=doc.data;
    for(const id of pos.path){
      data=data?.nodes?.find(n=>n.id===id)?.child;
      if(!data)return false;
    }
    return true;
  }
  async function restore(pos){
    const doc=documentOf(pos);
    if(!matches(doc,pos.path))await mount(doc,pos.path,false);
    document.body.classList.remove('inspector-open','library-open');
    const index=new Map(diagramItems().map(c=>[c.id,c]));
    const cells=pos.ids.map(id=>index.get(id)).filter(Boolean);
    if(modeler){
      modeler.get('selection').select(cells);
      modeler.get('canvas').zoom(pos.zoom);
    }else{
      diagram.graph.setSelectionCells(cells);
      diagram.graph.view.setScale(pos.zoom);
    }
    const area=visibleArea();
    positionViewport(pos.cx-area.width/2,pos.cy-area.height/2);
    let missing=cells.length!==pos.ids.length;
    if(cells[0]?.notationType==='table'){
      tableFields(cells[0]);
      if(pos.field){
        const i=cells[0].value.split('\n').slice(1).findIndex(row=>parseTableField(row).name===pos.field);
        if(i>=0){
          $('fields').open=true;
          $('columnRow').value=String(i);
          $('columnRow').onchange();
          $('columnName').scrollIntoView({block:'nearest'});
        }else missing=true;
      }
    }
    refreshZoom();requestMap();
    if(missing)status('Область открыта. Часть выделения больше недоступна.');
  }
  function travel(from,to){
    enqueue(async()=>{
      await flush();
      const before=capture();
      while(from.length&&!available(from.at(-1)))from.pop();
      if(from.length){
        await restore(from.at(-1));
        from.pop();push(to,before);
      }else status('Предыдущий лист больше недоступен.');
      update();
    });
  }
  function save(next){
    try{localStorage.setItem(storageKey,JSON.stringify(next))}
    catch{$('markNotice').textContent='Браузер не смог сохранить закладки.';return false}
    marks=next;render();return true;
  }
  function render(){
    const list=$('markList');
    list.replaceChildren();
    $('markNotice').textContent=marks.length?'Сохранено · '+marks.length:'Пока нет закладок.';
    for(const pos of marks){
      const row=document.createElement('div');
      const go=traceButton(pos.name,()=>{
        $('markDialog').close();
        enqueue(async()=>{
          await flush();
          if(!available(pos))return status('Лист больше недоступен.');
          const before=capture();
          await restore(pos);
          push(back,before);forward.length=0;update();
        });
      });
      go.disabled=!available(pos);
      go.append(traceElement('small',go.disabled?'Лист недоступен':documentOf(pos).name+' · '+Math.round(pos.zoom*100)+'%'));
      const remove=traceButton('Удалить',()=>save(marks.filter(item=>item!==pos)));
      remove.setAttribute('aria-label','Удалить закладку '+pos.name);
      row.append(go,remove);list.append(row);
    }
  }
  function setup(){
    try{
      const data=JSON.parse(localStorage.getItem(storageKey));
      if(Array.isArray(data))marks=data.filter(p=>p&&typeof p.name==='string'&&Array.isArray(p.ids)&&
        Array.isArray(p.path)&&[p.cx,p.cy,p.zoom].every(Number.isFinite)&&p.zoom>0);
    }catch{}
    document.addEventListener('keydown',e=>{
      if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented||
        e.target.closest('input,textarea,select,[contenteditable=true]')||document.querySelector('dialog[open]'))return;
      const button=e.code==='BracketLeft'?$('navBack'):e.code==='BracketRight'?$('navNext'):null;
      if(button&&!button.disabled){e.preventDefault();button.click()}
    });
    $('navBack').onclick=()=>travel(back,forward);
    $('navNext').onclick=()=>travel(forward,back);
    $('navMarks').onclick=()=>enqueue(async()=>{
      await flush();
      const pos=capture();
      const input=$('markName');
      input.value=(pos.field?pos.title+'.'+pos.field:pos.title).slice(0,100);
      render();$('markDialog').showModal();input.select();
      $('markForm').onsubmit=e=>{
        e.preventDefault();
        const name=input.value.trim();
        if(!name){$('markNotice').textContent='Введите название.';input.focus();return}
        if(save([{...pos,name},...marks]))input.value='';
      };
    });
    $('markClose').onclick=()=>$('markDialog').close();
    update();
  }
  return {matches,remember,setup};
})();
