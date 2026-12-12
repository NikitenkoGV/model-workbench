// Palette, allowed connector styles and a runnable example for each diagram family.
const shapes = {};
function shape(key,label,style,width=154,height=62) { shapes[key]={label,style,width,height}; }
shape('actor','Актор','shape=stick;verticalLabelPosition=bottom;verticalAlign=top',46,74);
shape('use','Прецедент','shape=ellipse;perimeter=ellipsePerimeter',160,70);
shape('boundary','Граница системы','shape=swimlane;startSize=30;fillColor=none',390,230);
shape('action','Действие','rounded=1');shape('choice','Решение','shape=rhombus;perimeter=rhombusPerimeter',100,80);
shape('initial','Начало','shape=ellipse;perimeter=ellipsePerimeter;fillColor=#183b39;fontSize=0',24,24);
shape('final','Конец','shape=bullseye;fillColor=#ffffff;fontSize=0',28,28);
shape('fork','Синхронизация','fillColor=#183b39;fontSize=0',130,8);
shape('life','Линия жизни','shape=lifeline;verticalAlign=top;spacingTop=7',152,300);
shape('state','Состояние','rounded=1;arcSize=35');
shape('class','Класс','shape=classParts;align=left;verticalAlign=top;spacing=6',190,105);
shape('table','Таблица','shape=boxParts;align=left;verticalAlign=top;spacing=6',205,110);
shape('entity','Сущность','');shape('attribute','Атрибут','shape=ellipse;perimeter=ellipsePerimeter');shape('relation','Отношение','shape=rhombus;perimeter=rhombusPerimeter',130,78);
shape('terminal','Начало / конец','rounded=1;arcSize=75');shape('step','Операция','');
shape('io','Ввод / вывод','shape=slant');
shape('function','Функция','shape=icomBox',180,80);shape('interface','Граница стрелки','strokeColor=none;fillColor=none',100,24);shape('external','Внешний объект','');shape('store','Хранилище','shape=store');
shape('process','Процесс','shape=ellipse;perimeter=ellipsePerimeter',140,78);shape('event','Событие','shape=hexagon;fillColor=#fff4d8');
shape('operator','Логический оператор','shape=ellipse;perimeter=ellipsePerimeter',48,48);
shape('role','Роль','rounded=1;fillColor=#fceeb4');
shape('business','Бизнес-процесс','shape=processBox;rounded=1;fillColor=#fff2bf');
shape('app','Компонент приложения','shape=componentBox;fillColor=#d4edf5');
shape('object','Объект данных','shape=boxParts;fillColor=#d4edf5');
shape('tech','Узел инфраструктуры','shape=cubeBox;fillColor=#dff2d2');
shape('component','Компонент','shape=componentBox');shape('node','Узел','shape=cubeBox');
const lines={};
function line(key,label,style='endArrow=block;endFill=1'){lines[key]={label,style}}
line('flow','Переход');line('assoc','Ассоциация','endArrow=none');
line('include','«include»','dashed=1;endArrow=open');line('extend','«extend»','dashed=1;endArrow=open');
line('inherit','Обобщение','endArrow=block;endFill=0');line('compose','Композиция','startArrow=diamond;startFill=1;endArrow=none');
line('aggregate','Агрегация','startArrow=diamond;startFill=0;endArrow=none');
line('call','Вызов','endArrow=block');line('reply','Ответ','dashed=1;endArrow=open');line('async','Асинхронное сообщение','endArrow=open');
line('oneMany','Один — много','startArrow=one;endArrow=many');line('oneZeroMany','Один — ноль или много','startArrow=one;endArrow=zeroMany');
line('oneOne','Один — один','startArrow=one;endArrow=one');line('manyMany','Многие — многие','startArrow=many;endArrow=many');
line('identify','Идентифицирующая','endArrow=oval;endFill=1');line('nonIdentify','Неидентифицирующая','dashed=1;endArrow=oval;endFill=1');
line('input','Вход','entryX=0;entryY=0.5;endArrow=block');line('control','Управление','entryX=0.5;entryY=0;endArrow=block');
line('mechanism','Механизм','entryX=0.5;entryY=1;endArrow=block');line('output','Выход','exitX=1;exitY=0.5;endArrow=block');
line('realize','Реализация','dashed=1;endFill=0;endArrow=block');line('serve','Обслуживание','endArrow=open');line('access','Доступ','dashed=1;endArrow=open');
const catalog={};
function notation(key,name,palette,edges,nodes,links) { catalog[key]={name,palette:palette.split(' '),edges:edges.split(' '),nodes,links}; }
notation('usecase','UML · Use Case','actor use boundary','assoc include extend inherit',[['actor','Покупатель',50,110],['use','Оформить заказ',265,85],['use','Выбрать адрес',520,200]],[[0,1,'assoc'],[1,2,'include','«include»']]);
notation('activity','UML · Activity','initial action choice fork final','flow',[['initial','',50,110],['action','Проверить корзину',170,90],['choice','Есть товары?',420,85],['final','',650,110]],[[0,1],[1,2],[2,3,'flow','[да]']]);
notation('sequence','UML · Sequence','life','call reply async',[['life','Клиент',50,50],['life','API заказов',300,50],['life','База данных',550,50]],[[0,1,'call','Создать заказ'],[1,2,'call','INSERT'],[2,1,'reply','order_id'],[1,0,'reply','201 Created']]);
notation('state','UML · State Machine','initial state choice final','flow',[['initial','',35,110],['state','Новый',120,90],['state','В обработке',335,90],['state','Отправлен',550,90]],[[0,1],[1,2,'flow','оплачен'],[2,3,'flow','передан в доставку']]);
notation('class','UML · Class','class','assoc inherit compose aggregate',[['class','Заказ\n− номер: Integer\n+ подтвердить()',75,95],['class','Позиция заказа\n− количество: Integer\n+ стоимость()',395,95]],[[0,1,'compose','1     1..*']]);
notation('deployment','UML · Deployment','node component','assoc realize',[['node','Сервер приложений',70,110],['node','Сервер БД',385,110]],[[0,1,'assoc','TCP / PostgreSQL']]);
notation('crow','ERD · Crow’s Foot','table','oneZeroMany oneMany oneOne manyMany',[['table','orders\nPK order_id: bigint\ncreated_at: timestamp',70,90],['table','order_lines\nPK, FK order_id: bigint\nPK line_no: int\nquantity: int',430,90]],[[0,1,'oneMany','содержит']]);
notation('chen','ERD · Чен','entity relation attribute','assoc',[['entity','Заказ',50,140],['relation','Содержит',330,130],['entity','Позиция заказа',610,140],['attribute','Номер заказа',50,290]],[[0,1,'assoc','1'],[1,2,'assoc','N'],[0,3,'assoc']]);
notation('flowchart','Блок-схема','terminal step choice io','flow',[['terminal','Начало',45,95],['io','Ввести сумму',270,95],['choice','Сумма > 0?',510,85],['step','Записать заказ',495,255]],[[0,1],[1,2],[2,3,'flow','Да']]);
notation('idef0','IDEF0','function interface external','input control mechanism output',[['function','Собрать заказ',300,175],['interface','',60,203],['interface','',340,35],['interface','',340,355],['interface','',640,203],['interface','',60,186]],[[1,0,'input','Заказ'],[2,0,'control','Регламент'],[3,0,'mechanism','Кладовщик'],[0,4,'output','Посылка'],[5,0,'input','Товар']]);
notation('idef1x','IDEF1X','table','identify nonIdentify',[['table','Заказ\nPK order_id\ncreated_at',80,95],['table','Позиция\nPK, FK order_id\nPK line_no\nquantity',430,95]],[[0,1,'identify']]);
notation('epc','EPC','event action operator role','flow assoc',[['event','Заказ получен',55,90],['action','Проверить заказ',280,90],['operator','XOR',505,100],['event','Заказ принят',640,45],['event','Заказ отклонён',640,195]],[[0,1],[1,2],[2,3],[2,4]]);
notation('dfd','DFD','external process store','flow',[['external','Покупатель',50,100],['process','1.0\nРегистрация заказа',295,90],['store','D1  Заказы',555,100]],[[0,1,'flow','Заявка'],[1,2,'flow','Данные заказа']]);
notation('archimate','ArchiMate','business role app object tech','serve access realize assoc',[['business','Обработка заказа',305,40],['app','Order Service',305,190],['object','Заказ',565,190],['tech','Сервер',55,190]],[[1,0,'serve'],[1,2,'access'],[3,1,'serve']]);

notation('storage','Модель хранилища','table','assoc',[],[]);
