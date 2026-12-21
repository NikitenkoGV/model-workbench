'use strict';

function exportCells(selected,includeLinks){
  const cells=new Set(selected);
  if(includeLinks){
    for(const c of diagramItems()){
      if(isLink(c)&&cells.has(c.source)&&cells.has(c.target))cells.add(c);
    }
  }
  return cells;
}

function cropProcess(root,cells){
  const registry=modeler.get('elementRegistry'),layer=modeler.get('canvas').getActiveLayer();
  const inverse=layer.getScreenCTM().inverse();
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  // Measure only actual graphics and external labels, without hit targets or selection outlines.
  for(const node of root.querySelectorAll('.djs-element')){
    const c=registry.get(node.getAttribute('data-element-id'));
    if(!c||!cells.has(c.labelTarget||c)){node.remove();continue}
    const visual=registry.getGraphics(c)?.querySelector(':scope > .djs-visual');
    if(!visual||!visual.getScreenCTM())continue;
    const b=visual.getBBox(),matrix=inverse.multiply(visual.getScreenCTM());
    for(const x of [b.x,b.x+b.width])for(const y of [b.y,b.y+b.height]){
      const p=new DOMPoint(x,y).matrixTransform(matrix);
      left=Math.min(left,p.x);top=Math.min(top,p.y);
      right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
    }
  }
  if(!Number.isFinite(left+top+right+bottom))throw Error('Нет видимых элементов для экспорта.');
  const w=Math.ceil(right-left)+32,h=Math.ceil(bottom-top)+32;
  root.setAttribute('viewBox',[left-16,top-16,w,h].join(' '));
  root.setAttribute('width',w);root.setAttribute('height',h);
}

// Each entry represents one sheet. IDEF0 child sheets can be printed independently.
function projectSheets(){
  const entries=[];
  function append(doc,data,name,path){
    entries.push({name,data,kind:doc.kind,checked:doc===current&&JSON.stringify(path)===JSON.stringify(pathIds)});
    for(const n of data?.nodes||[]){
      if(n.child)append(doc,n.child,name+' / '+[n.code,n.label.split('\n')[0]].filter(Boolean).join(' · '),[...path,n.id]);
    }
  }
  for(const d of documents)append(d,d.data,d.name,[]);
  return entries;
}

async function sheetImage(entry){
  // Use a separate renderer so selection, history and the live view remain intact.
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:-5000px;top:0;width:1500px;height:1100px;overflow:hidden;pointer-events:none;opacity:0';
  document.body.append(host);
  let editor;
  try{
    let svg;
    if(entry.kind==='bpmn'){
      editor=new BpmnJS({container:host,moddleExtensions:{mw:designExtension},additionalModules:[{translate:['value',translate]}]});
      await editor.importXML(entry.data);
      installBpmnDesign(editor);
      svg=(await editor.saveSVG()).svg;
    }else{
      const noop=()=>{};
      const view=createGraph(host,entry.kind,structuredClone(entry.data),noop,noop,noop,noop);
      editor=view.graph;
      svg=view.exportSVG();
    }
    const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
    const w=parseFloat(root.getAttribute('width')),h=parseFloat(root.getAttribute('height'));
    if(root.localName!=='svg'||!(w>0&&h>0))throw Error('Не удалось получить изображение');
    root.querySelectorAll('.djs-hit,.djs-outline,.djs-resizer').forEach(n=>n.remove());
    const raw=new XMLSerializer().serializeToString(root);
    return {name:entry.name,w,h,raw};
  }catch(e){throw Error(entry.name+' — '+e.message)}
  finally{editor?.destroy();host.remove()}
}

function setupImageExport(){
  const dialog=$('imageDialog'),preview=$('imagePreview'),save=$('imageSave'),info=$('imageInfo');
  let selected,processSvg,url,version=0,output;
  let entries=[];
  const urls=[];
  function objectURL(raw){
    const src=URL.createObjectURL(new Blob([raw],{type:'image/svg+xml'}));
    urls.push(src);
    return src;
  }
  function showList(){
    const list=$('bundleList');
    list.replaceChildren();
    entries.forEach((entry,index)=>{
      const row=document.createElement('div'),label=document.createElement('label');
      const check=document.createElement('input');
      check.type='checkbox';check.checked=entry.checked;
      row.classList.toggle('included',entry.checked);
      check.onchange=()=>{
        entry.checked=check.checked;row.classList.toggle('included',entry.checked);render();
      };
      label.append(check,entry.name);
      row.append(label);
      for(const delta of [-1,1]){
        const next=index+delta;
        const button=traceButton(delta===1?'↓':'↑',()=>{
          [entries[index],entries[next]]=[entries[next],entries[index]];
          showList();
          list.children[next].querySelector('input').focus();
          render();
        });
        button.disabled=!entries[next];
        button.setAttribute('aria-label',(delta===1?'Ниже · ':'Выше · ')+entry.name);
        row.append(button);
      }
      list.append(row);
    });
  }
  for(const id of ['bundleNone','bundleAll'])$(id).onclick=()=>{
    for(const e of entries)e.checked=id==='bundleAll';
    showList();render();
  };
  async function ready(layout,token){
    await Promise.all([...layout.sheets.querySelectorAll('img')].map(img=>img.decode()));
    if(token!==version)return;
    output={print:true};
    info.textContent=layout.description;
    save.textContent='Печать / PDF';save.disabled=false;
  }
  function clear(){
    $('paperPreview').replaceChildren();
    $('printSheets')?.remove();$('printStyle')?.remove();
    for(const src of urls.splice(0))URL.revokeObjectURL(src);
    url=null;output=null;save.disabled=true;preview.removeAttribute('src');preview.hidden=true;
  }
  async function render(){
    const token=++version;
    clear();
    try{
      const partial=$('imageScope').value==='part',png=$('imageFormat').value==='PNG';
      const print=$('imageFormat').value==='PDF';
      dialog.querySelectorAll('.rasterChoice').forEach(el=>el.hidden=print);
      dialog.querySelectorAll('.paperChoice').forEach(el=>el.hidden=!print);
      $('paperOptions').hidden=!print;
      $('imageStage').hidden=print;
      const scale=png?Number($('imageScale').value):1;
      $('imageScale').disabled=!png;
      $('imageLinkRow').hidden=!partial;
      const bundle=$('imageScope').value==='bundle';
      $('bundleOptions').hidden=!bundle;
      if(bundle){
        if(!entries.length){entries=projectSheets();showList()}
        const picks=entries.filter(e=>e.checked);
        $('bundleCount').textContent='Листов · '+picks.length+' из '+entries.length;
        if(!picks.length)throw Error('Выберите хотя бы один лист.');
        if(picks.length>36)throw Error('Выберите не более 36 листов за одну печать.');
        const images=[];
        for(const entry of picks){
          info.textContent='Подготовка листа '+(images.length+1)+' из '+picks.length;
          entry.image??=sheetImage(entry);
          const {raw,...data}=await entry.image;
          if(token!==version)return;
          images.push({...data,url:objectURL(raw)});
        }
        await ready(preparePrint(images,true),token);
        return;
      }
      const cells=partial?exportCells(selected,$('imageLinks').checked):null;
      const svg=modeler?processSvg:diagram.exportSVG(cells);
      const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
      if(root.localName!=='svg')throw Error('Не удалось сформировать SVG.');
      if(modeler){
        root.querySelectorAll('.djs-hit,.djs-outline,.djs-resizer').forEach(n=>n.remove());
        if(cells)cropProcess(root,cells);
      }
      const w=parseFloat(root.getAttribute('width')),h=parseFloat(root.getAttribute('height'));
      if(!(w>0&&h>0))throw Error('Проверьте размеры схемы.');
      if(print||$('imageBg').value==='white'){
        const [x,y]=root.hasAttribute('viewBox')?root.getAttribute('viewBox').split(/[ ,]+/):[0,0];
        const rect=root.ownerDocument.createElementNS(root.namespaceURI,'rect');
        for(const [k,v] of Object.entries({x,y,width:w,height:h,fill:'#fff'}))rect.setAttribute(k,v);
        root.prepend(rect);
      }
      const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
      const raw=new XMLSerializer().serializeToString(root);
      url=objectURL(raw);
      preview.src=url;
      info.textContent='Подготовка предпросмотра…';
      await preview.decode();
      if(token!==version)return;
      if(print){
        const name=current.name+(partial?' — фрагмент':'');
        await ready(preparePrint([{url,w,h,name}]),token);
        return;
      }
      preview.hidden=false;
      if(png&&(width>16384||height>16384||width*height>32000000))
        throw Error('Для PNG уменьшите масштаб или выделите меньше объектов. Также доступен SVG.');
      output={raw,width,height,png,name:current.name+(partial?' — фрагмент':'')};
      info.textContent=(partial?'Объектов · '+cells.size+'  /  ':'')+width+' × '+height+' пикс.';
      save.textContent=png?'Скачать PNG':'Скачать SVG';save.disabled=false;
    }catch(error){if(token===version)info.textContent=error.message}
  }
  $('imageOpen').onclick=()=>enqueue(async()=>{
    await flush();
    selected=designSelection();
    processSvg=modeler?(await modeler.saveSVG()).svg:null;
    $('imageScope').options[1].disabled=!selected.length;
    $('imageScope').value=selected.length?'part':'all';
    $('imageLinks').checked=true;
    dialog.showModal();render();
  });
  for(const id of ['imageLinks','imageBg','imageScale','paperSize','paperDirection','paperScale','paperHeader'])$(id).onchange=render;
  $('bookCover').onchange=()=>{
    $('bookFields').hidden=!$('bookCover').checked;
    render();
  };
  $('bookContents').onchange=render;
  $('bookFields').oninput=()=>document.querySelectorAll('.bookCover').forEach(fillCover);
  $('imageScope').onchange=()=>{
    if($('imageScope').value==='bundle')$('imageFormat').value='PDF';
    render();
  };
  $('imageFormat').onchange=()=>{
    if($('imageFormat').value!=='PDF'&&$('imageScope').value==='bundle')$('imageScope').value='all';
    render();
  };
  $('imageClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{
    version++;clear();entries=[];$('bundleList').replaceChildren();selected=processSvg=null;
    $('bookCover').checked=$('bookContents').checked=false;
    $('bookFields').hidden=true;
    for(const input of $('bookFields').querySelectorAll('input'))input.value='';
  };
  save.onclick=async()=>{
    if(!output)return;
    if(output.print){window.print();return}
    const {raw,width,height,png,name}=output,token=version;
    if(!png){download(name+'.svg',raw,'image/svg+xml');return}
    save.disabled=true;
    try{
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      canvas.getContext('2d').drawImage(preview,0,0,width,height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('Недостаточно памяти. Уменьшите масштаб PNG.');
      if(token===version)download(name+'.png',blob,'image/png');
    }catch(error){if(token===version)info.textContent=error.message}
    finally{if(token===version)save.disabled=false}
  };
}

function fillCover(sheet){
  sheet.querySelector('.bookTitle').textContent=$('bookTitle').value.trim()||'Комплект диаграмм';
  const details=sheet.querySelector('.bookDetails');
  details.replaceChildren();
  for(const [key,label] of [['bookAuthor','Автор'],['bookVersion','Версия'],['bookDate','Дата']]){
    const value=$(key).value.trim();
    if(value)details.append(traceElement('span',label),traceElement('strong',key==='bookDate'?value.split('-').reverse().join('.'):value));
  }
}

// Plan front matter and tiled drawings together before assigning page numbers.
function preparePrint(images,bundle=false){
  const cover=bundle&&$('bookCover').checked,contents=bundle&&$('bookContents').checked;
  const [short,long]=$('paperSize').value==='A3'?[297,420]:[210,297];
  const header=$('paperHeader').checked,mode=$('paperScale').value,overlap=5;
  function plan(wide,{url,w,h,name}){
    const width=wide?long:short,height=wide?short:long;
    const innerW=width-20,innerH=height-20-(header?10:0);
    const scale=mode==='fit'?Math.min(innerW/w,innerH/h):Number(mode)/100*25.4/96;
    const artW=w*scale,artH=h*scale;
    const count=(length,room)=>Math.max(1,Math.ceil((length-overlap)/(room-overlap)-1e-8));
    const cols=mode==='fit'?1:count(artW,innerW),rows=mode==='fit'?1:count(artH,innerH);
    return {url,name,wide,width,height,innerW,innerH,scale,artW,artH,cols,rows,total:cols*rows};
  }
  const direction=$('paperDirection').value;
  function book(wide){
    const pages=images.map(image=>plan(wide,image));
    const perPage=Math.floor((pages[0].height-52)/13);
    const tocCount=contents?Math.ceil(pages.length/perPage):0;
    const total=pages.reduce((n,p)=>n+p.total,Number(cover)+tocCount);
    const score=pages.reduce((n,p)=>n+p.scale,0);
    return {pages,total,score,perPage,tocCount};
  }
  const plans=direction==='auto'?[book(true),book(false)]:[book(direction==='wide')];
  const {pages,total,perPage,tocCount}=plans.sort((a,b)=>a.total-b.total||b.score-a.score)[0];
  const {width,height,wide}=pages[0];
  if(total>36)throw Error('Получается больше 36 страниц. Уменьшите масштаб, выберите A3 или сократите состав печати.');
  const style=document.createElement('style');
  style.id='printStyle';
  style.textContent='@page {size:'+width+'mm '+height+'mm;margin:0}';
  const sheets=document.createElement('div'),preview=$('paperPreview');
  sheets.id='printSheets';
  const columns=images.length===1&&!cover&&!contents?pages[0].cols:1;
  const across=Math.min(columns,preview.clientWidth<400?2:3);
  preview.style.gridTemplateColumns='repeat('+columns+',max-content)';
  preview.style.justifyContent=columns>across?'start':'center';
  let page=0;
  function newPage(){
    const sheet=document.createElement('div');
    sheet.className='diagramPage';
    sheet.style.width=width+'mm';sheet.style.height=height+'mm';
    sheet.id='bookPage'+(++page);
    return sheet;
  }
  function publish(sheet){
    sheets.append(sheet);
    const thumb=sheet.cloneNode(true);
    thumb.removeAttribute('id');
    thumb.style.zoom=Math.min(1,(preview.clientWidth-24-10*across)/across/(width*96/25.4),300/(height*96/25.4));
    for(const link of thumb.querySelectorAll('a[data-page]')){
      link.onclick=e=>{
        e.preventDefault();
        const target=preview.children[Number(link.dataset.page)-1];
        if(target)target.scrollIntoView({block:'nearest'});
      };
    }
    preview.append(thumb);
  }
  if(cover){
    const sheet=newPage();
    sheet.classList.add('bookCover');
    sheet.append(traceElement('div','ДОКУМЕНТАЦИЯ ПРОЕКТА','bookKicker'),
      traceElement('div','','bookTitle'),traceElement('div','','bookDetails'),
      traceElement('div','Диаграмм · '+pages.length+'     /     Страниц · '+total,'bookStats'));
    fillCover(sheet);publish(sheet);
  }
  let first=Number(cover)+tocCount+1;
  for(let i=0;i<tocCount;i++){
    const sheet=newPage(),heading=traceElement('div','','bookHeading');
    heading.append(traceElement('strong','Оглавление'),traceElement('span',header?page+' / '+total:''));
    sheet.append(heading);
    for(const [j,item] of pages.slice(i*perPage,(i+1)*perPage).entries()){
      const link=traceElement('a','','bookEntry');
      link.href='#bookPage'+first;
      link.dataset.page=String(first);
      const end=first+item.total-1;
      link.append(traceElement('span',String(i*perPage+j+1).padStart(2,'0')),
        traceElement('strong',item.name),traceElement('span',first===end?String(first):first+'–'+end));
      sheet.append(link);
      first=end+1;
    }
    publish(sheet);
  }
  for(const {url,name,cols,rows,artW,artH,innerW,innerH} of pages){
    const offsetX=(innerW+(cols-1)*(innerW-overlap)-artW)/2;
    const offsetY=(innerH+(rows-1)*(innerH-overlap)-artH)/2;
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
      const sheet=newPage();
      if(header){
        const title=document.createElement('div');
        title.className='pageHeading';
        title.append(traceElement('strong',name),traceElement('span',page+' / '+total));
        sheet.append(title);
      }
      const clip=document.createElement('div'),img=new Image();
      clip.className='pageClip';
      clip.style.width=innerW+'mm';clip.style.height=innerH+'mm';
      img.src=url;img.alt='';
      Object.assign(img.style,{width:artW+'mm',height:artH+'mm',
        left:(offsetX-col*(innerW-overlap))+'mm',top:(offsetY-row*(innerH-overlap))+'mm'});
      clip.append(img);sheet.append(clip);publish(sheet);
    }
  }
  document.head.append(style);document.body.append(sheets);
  return {sheets,description:$('paperSize').value+' · '+(wide?'альбомная':'книжная')+
    ' · Страниц '+total+(bundle?' · Листов '+images.length:total>1?' ('+pages[0].cols+' × '+pages[0].rows+')':'')};
}
