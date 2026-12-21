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

function setupImageExport(){
  const dialog=$('imageDialog'),preview=$('imagePreview'),save=$('imageSave'),info=$('imageInfo');
  let selected,processSvg,url,version=0,output;
  function clear(){
    if(url)URL.revokeObjectURL(url);
    url=null;output=null;save.disabled=true;preview.removeAttribute('src');preview.hidden=true;
  }
  async function render(){
    const token=++version;
    clear();
    try{
      const partial=$('imageScope').value==='part',png=$('imageFormat').value==='PNG';
      const scale=png?Number($('imageScale').value):1;
      $('imageScale').disabled=!png;
      $('imageLinkRow').hidden=!partial;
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
      if($('imageBg').value==='white'){
        const [x,y]=root.hasAttribute('viewBox')?root.getAttribute('viewBox').split(/[ ,]+/):[0,0];
        const rect=root.ownerDocument.createElementNS(root.namespaceURI,'rect');
        for(const [k,v] of Object.entries({x,y,width:w,height:h,fill:'#fff'}))rect.setAttribute(k,v);
        root.prepend(rect);
      }
      const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
      const raw=new XMLSerializer().serializeToString(root);
      url=URL.createObjectURL(new Blob([raw],{type:'image/svg+xml'}));
      preview.src=url;
      info.textContent='Подготовка предпросмотра…';
      await preview.decode();
      if(token!==version)return;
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
  for(const id of ['imageScope','imageLinks','imageBg','imageScale','imageFormat'])$(id).onchange=render;
  $('imageClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{version++;clear();selected=processSvg=null};
  save.onclick=async()=>{
    if(!output)return;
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
