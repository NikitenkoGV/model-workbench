// A collaboration with a black-box customer and two lanes in the shop.
function orderProcess() {
  const shape=(id,x,y,w,h,attrs='')=>`<bpmndi:BPMNShape id="DI_${id}" bpmnElement="${id}" bioc:stroke="#375953" bioc:fill="${({Start:'#d8efd5',Check:'#e0f0eb',Decision:'#fff0c7',Refuse:'#fce7df',Pack:'#dcecf4',EndOk:'#cee8d1',EndNo:'#f6dcd7'})[id]||'#ffffff'}" ${attrs}><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/></bpmndi:BPMNShape>`;
  const edge=(id,points)=>`<bpmndi:BPMNEdge id="DI_${id}" bpmnElement="${id}">${points.map(([x,y])=>`<di:waypoint x="${x}" y="${y}"/>`).join('')}</bpmndi:BPMNEdge>`;
  const flows=[
    ['F1','Start','Check','',[[180,228],[236,228]]],
    ['F2','Check','Decision','',[[356,228],[415,228]]],
    ['F3','Decision','Refuse','Нет',[[465,228],[535,228]]],
    ['F4','Refuse','EndNo','',[[655,228],[735,228]]],
    ['F5','Decision','Pack','Да',[[440,253],[440,380],[535,380]]],
    ['F6','Pack','EndOk','',[[655,380],[735,380]]]
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_Order" targetNamespace="urn:model-workbench">
<bpmn:collaboration id="Collab"><bpmn:participant id="Customer" name="Покупатель"/><bpmn:participant id="Shop" name="Интернет-магазин" processRef="Process"/><bpmn:messageFlow id="Request" name="Заказ" sourceRef="Customer" targetRef="Start"/></bpmn:collaboration>
<bpmn:process id="Process" isExecutable="false"><bpmn:laneSet id="Roles">
<bpmn:lane id="Sales" name="Отдел продаж">${['Start','Check','Decision','Refuse','EndNo'].map(id=>`<bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join('')}</bpmn:lane>
<bpmn:lane id="Warehouse" name="Склад"><bpmn:flowNodeRef>Pack</bpmn:flowNodeRef><bpmn:flowNodeRef>EndOk</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
<bpmn:startEvent id="Start" name="Получен заказ"><bpmn:messageEventDefinition id="MessageStart"/></bpmn:startEvent>
<bpmn:userTask id="Check" name="Проверить наличие"/><bpmn:exclusiveGateway id="Decision" name="Есть в наличии?"/>
<bpmn:sendTask id="Refuse" name="Сообщить об отказе"/><bpmn:endEvent id="EndNo" name="Отказ"/>
<bpmn:manualTask id="Pack" name="Собрать заказ"/><bpmn:endEvent id="EndOk" name="Заказ собран"/>
${flows.map(([id,a,b,label])=>`<bpmn:sequenceFlow id="${id}" sourceRef="${a}" targetRef="${b}" name="${label}"/>`).join('')}</bpmn:process>
<bpmndi:BPMNDiagram id="Diagram"><bpmndi:BPMNPlane id="Plane" bpmnElement="Collab">
${shape('Customer',45,35,800,62,'isHorizontal="true"')}${shape('Shop',45,148,800,306,'isHorizontal="true"')}
${shape('Sales',75,148,770,158,'isHorizontal="true"')}${shape('Warehouse',75,306,770,148,'isHorizontal="true"')}
${shape('Start',144,210,36,36)}${shape('Check',236,188,120,80)}${shape('Decision',415,203,50,50,'isMarkerVisible="true"')}
${shape('Refuse',535,188,120,80)}${shape('EndNo',735,210,36,36)}${shape('Pack',535,340,120,80)}${shape('EndOk',735,362,36,36)}
${flows.map(([id,a,b,label,points])=>edge(id,points)).join('')}${edge('Request',[[162,97],[162,210]])}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
}
