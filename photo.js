(()=>{
// 图片标记尺寸参数：统一集中管理，供本文件及 window.LinuoPhotoConfig 外部调用
const PHOTO_SIZE = window.LinuoPhotoConfig = Object.freeze({
  IMAGE_MAX_HEIGHT: 900, // 导入照片统一压缩后的最大高度（像素）
  CAMERA_MAX_EDGE: 1200, // 相机拍摄照片最长边上限（像素）
  IMAGE_JPEG_QUALITY: 0.88, // 图片压缩及保存 JPEG 质量
  CONTROL_POINT_BASE: 10, // 控制点基础半径（像素）
  CONTROL_POINT_SCALE: 2.5, // 控制点视觉放大倍率
  CONTROL_POINT_HIT_BASE: 18, // 控制点额外触控范围（像素）
  CONTROL_POINT_HIT_SCALE: 0.012, // 控制点随画布宽度变化的触控比例
  MARK_SCALE: 1.6, // 标注线条、箭头及端点统一倍率
  DEFAULT_FONT_SCALE: 1.2, // 默认标注字号倍率
  DOODLE_IDLE_MS: 1000, // 涂鸦连续绘制停止等待时间（毫秒）
  MARK_LINE_MIN: 0.8, // 标注线条最小宽度（像素）
  MARK_LINE_RATIO: 850, // 标注线条随画布宽度缩放的除数
  ARROW_MIN: 5, // 箭头最小尺寸（像素）
  ARROW_RATIO: 115, // 箭头随画布宽度缩放的除数
  DOT_MIN: 3, // 标注圆点最小半径（像素）
  DOT_RATIO: 260, // 标注圆点随画布宽度缩放的除数
  DIM_FONT_MIN: 13, // 尺寸文字最小字号（像素）
  DIM_FONT_RATIO: 55, // 尺寸文字随画布宽度缩放的除数
  LABEL_HEIGHT_RATIO: 1.5, // 文字底板高度相对字号的比例
  LABEL_PADDING_RATIO: 0.35, // 文字底板左右留白相对字号的比例
  SHAPE_THICK_SCALE: 1.5, // 图形粗线倍率
  SHAPE_THIN_SCALE: 0.9 // 图形细线倍率
});
const root=document.getElementById('photoApp');
if(!root)return;
const $=id=>root.querySelector('#'+id)||document.getElementById(id), canvas=$('canvas'),ctx=canvas.getContext('2d');
const colors=['#f5e642','#ed3029','#2878f0','#32a852','#8b5cf6','#ffffff'];
const MARK_SCALE=PHOTO_SIZE.MARK_SCALE; // 标注线条粗细及端点大小统一倍率

// ==================================================
// 全局字号控制：文字、长度标注、箭头、线条统一倍率
// 屏幕预览与图片导出共用同一套计算公式
// ==================================================

function markLineWidth(width,scale=fontScale){
 return Math.max(PHOTO_SIZE.MARK_LINE_MIN,width/PHOTO_SIZE.MARK_LINE_RATIO)*scale*MARK_SCALE;
}

function markArrowSize(width,scale=fontScale){
 return Math.max(PHOTO_SIZE.ARROW_MIN,width/PHOTO_SIZE.ARROW_RATIO)*scale*MARK_SCALE;
}

function markDotRadius(width,scale=fontScale){
 return (
   Math.max(PHOTO_SIZE.DOT_MIN,width/PHOTO_SIZE.DOT_RATIO)*MARK_SCALE*scale +
   Math.max(2.5,Math.max(PHOTO_SIZE.ARROW_MIN,width/PHOTO_SIZE.ARROW_RATIO)*MARK_SCALE*scale*.34)
 )/2;
}

function dimensionFontSize(width,scale=fontScale){
 return Math.max(PHOTO_SIZE.DIM_FONT_MIN,width/PHOTO_SIZE.DIM_FONT_RATIO)*scale;
}

// 不再使用旧文字对象保存的固定字号，全部跟随全局字号
function annotationTextSize(item,width){
 return dimensionFontSize(width,fontScale);
}
let doodleIdleTimer=null;
let color='#ed3029',fontScale=PHOTO_SIZE.DEFAULT_FONT_SCALE,arrowStyle=(window.LinuoBase?.getStorage('linuo_arrow_style','dot'))||'dot',lineStyle=(window.LinuoBase?.getStorage('linuo_line_style','dashed'))||'dashed',graphicLineStyle=localStorage.getItem('linuo_graphic_line_style')||'thick-dashed',labelStyle=localStorage.getItem('linuo_label_style')||'white',photo=null,photoBaseData='',photoName='照片',dims=[],texts=[],shapes=[],history=[],redoStack=[],mode='idle',firstPoint=null,pendingDim=null,selected=-1,selectedText=-1,selectedShape=-1,editingDimIndex=-1,textStart=null,livePoint=null,longPressTimer=null,longPressFired=false,photos=[],currentPhotoIndex=-1,view={scale:1,x:0,y:0},pointer=null;
if(labelStyle==='yellow')labelStyle='white';
// 双指缩放：记录当前触摸的手指
const panTouchPoints = new Map();
let lastPanTap=null,lastTouchZoomAt=0;
const toast=m=>{const t=$('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2100)};

function sharedInput(){return window.LinuoSharedInput||null;}
function setKeyFromShared(value){
 const val=String(value??'0').slice(0,9)||'0';
 $('valueInput').value=val;
 if(pendingDim){pendingDim.value=val;render()}
 else if(editingDimIndex>=0&&dims[editingDimIndex]){dims[editingDimIndex].value=val;render()}
}
function openNumericKeyboard(initialValue='0'){
 const api=sharedInput();
 if(!api||typeof api.openNumericInput!=='function'){toast('量房共享数字键盘尚未就绪');return false;}
 setKeyFromShared(initialValue);
 return api.openNumericInput({
  value:String(initialValue??'0'),
  onInput:value=>setKeyFromShared(value),
  onConfirm:value=>{setKeyFromShared(value);confirmNumeric();closeNumericKeyboard();$('valueInput').blur();}
 });
}
function closeNumericKeyboard(){const api=sharedInput();if(api&&typeof api.closeNumericInput==='function')api.closeNumericInput();}
colors.forEach(c=>{const b=document.createElement('button');b.className='swatch'+(c===color?' active':'');b.dataset.color=c;b.style.background=c;b.onclick=()=>{color=c;root.querySelectorAll('.swatch').forEach(x=>x.classList.remove('active'));b.classList.add('active');if(selected>=0){dims[selected].color=c;render()}else if(selectedText>=0&&texts[selectedText]){texts[selectedText].color=c;render();snapshot()}else if(selectedShape>=0&&shapes[selectedShape]){snapshot();shapes[selectedShape].color=c;render()}};$('colors').append(b)});
// 字号按钮：全局统一调整所有已有标注及后续新增标注
root.querySelectorAll('.fontbtn').forEach(b=>{
 b.onclick=()=>{
   const next=Number(b.dataset.size);

   if(!Number.isFinite(next)||next<=0)return;

   // 修改全局字号倍率
   fontScale=next;

   // 更新字号按钮选中状态
   root.querySelectorAll('.fontbtn').forEach(x=>{
     x.classList.toggle('active',x===b);
   });

   // 重新绘制全部文字、尺寸线、箭头和引线
   render();
 };
});

$('returnMeasureBtn').onclick=()=>{
 const api=sharedInput();if(api&&typeof api.closePhotoAnnotation==='function'){api.closePhotoAnnotation();return;}
 if(history.length>1)history.back();else toast('请使用浏览器返回按钮退出');
};
$('arrowStyle').value=arrowStyle;$('lineStyle').value=lineStyle;$('labelStyle').value=labelStyle;if($('graphicLineStyle'))$('graphicLineStyle').value=graphicLineStyle;
$('arrowStyle').onchange=()=>{arrowStyle=$('arrowStyle').value;localStorage.setItem('linuo_arrow_style',arrowStyle);window.dispatchEvent(new CustomEvent('linuo-annotation-style-change'));render()};
$('lineStyle').onchange=()=>{lineStyle=$('lineStyle').value;localStorage.setItem('linuo_line_style',lineStyle);window.dispatchEvent(new CustomEvent('linuo-annotation-style-change'));render()};
$('labelStyle').onchange=()=>{labelStyle=$('labelStyle').value;localStorage.setItem('linuo_label_style',labelStyle);render()};
$('confirmAnnotationSettings').onclick=async()=>{
 arrowStyle=$('arrowStyle').value;lineStyle=$('lineStyle').value;labelStyle=$('labelStyle').value;graphicLineStyle=$('graphicLineStyle')?.value||graphicLineStyle;
 localStorage.setItem('linuo_arrow_style',arrowStyle);
 localStorage.setItem('linuo_line_style',lineStyle);
 localStorage.setItem('linuo_label_style',labelStyle);
 localStorage.setItem('linuo_graphic_line_style',graphicLineStyle);
 window.dispatchEvent(new CustomEvent('linuo-annotation-style-change'));
 // 设置确认后立即重绘当前照片，不必再点击图形触发刷新。
 render();
 $('annotationSettings').classList.add('hidden');
 $('cameraModal').classList.remove('show');
 await stopCameraPreview();
 toast('设置已保存');
};

function snapshot(){history.push(JSON.stringify({dims,texts,shapes}));if(history.length>60)history.shift();redoStack=[]}
function restore(s){const o=JSON.parse(s);dims=o.dims||[];texts=o.texts||[];shapes=o.shapes||[];selected=-1;selectedText=-1;selectedShape=-1;render()}
function resizeCanvas(){if(!photo)return;const stage=$('stage'),w=stage.clientWidth,h=stage.clientHeight;let s=Math.min(w/photo.width,h/photo.height);canvas.width=photo.width;canvas.height=photo.height;canvas.style.width=(photo.width*s)+'px';canvas.style.height=(photo.height*s)+'px';view={scale:1,x:0,y:0};applyView();render()}
function applyView(){canvas.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.scale})`;}
function zoomPhotoAt(clientX,clientY){
 if(!photo)return;
 const rect=canvas.getBoundingClientRect();
 const nextScale=Math.min(4,Math.max(1,view.scale)*1.6);
 if(nextScale<=view.scale+0.001)return;
 const ratio=nextScale/view.scale;
 const centerX=rect.left+rect.width/2;
 const centerY=rect.top+rect.height/2;
 // 将双击点固定在屏幕原位置，以该点为中心放大。
 view.x+=(1-ratio)*(clientX-centerX);
 view.y+=(1-ratio)*(clientY-centerY);
 view.scale=nextScale;
 applyView();
}
function render(){
 if(!photo)return;
 ctx.clearRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(photo,0,0);
 dims.forEach((d,i)=>drawDim(d,i===selected));
 shapes.forEach((shape,i)=>drawGraphicShapeOn(ctx,shape,canvas.width,i===selectedShape));
 if(selectedShape>=0&&shapes[selectedShape])drawShapeControlPoints(shapes[selectedShape]);
 if(pointer?.kind==='doodleDraw'&&pointer.points?.length>1){drawGraphicShapeOn(ctx,{type:'doodle',points:pointer.points,color},canvas.width,false);}
 if(pointer?.kind==='shapeSecond'&&firstPoint){
   drawGraphicShapeOn(ctx,{type:mode.replace('shape-',''),x1:firstPoint.x,y1:firstPoint.y,x2:pointer.current.x,y2:pointer.current.y,color},canvas.width);
 }
 if(pendingDim)drawDim(pendingDim,true);
 if(pointer?.kind==='drawSecond'&&firstPoint){
   drawDim({x1:firstPoint.x,y1:firstPoint.y,x2:pointer.current.x,y2:pointer.current.y,value:'',color,offset:0,textOffset:0},false);
 }

 // 第一端点预览：拖动时跟随手指，松开后保留已确定的第一点标记
 const firstMark=pointer?.kind==='drawFirst'||pointer?.kind==='shapeFirst'?pointer.current:((mode==='draw'||mode.startsWith('shape-'))&&firstPoint?firstPoint:null);

 if(firstMark){
   const r=Math.max(8,canvas.width/100),arm=r*1.6;

   ctx.save();
   ctx.strokeStyle='#ef3c9b';
   ctx.lineWidth=Math.max(2,canvas.width/500);

   ctx.beginPath();
   ctx.arc(firstMark.x,firstMark.y,r,0,Math.PI*2);

   ctx.moveTo(firstMark.x-arm,firstMark.y);
   ctx.lineTo(firstMark.x+arm,firstMark.y);

   ctx.moveTo(firstMark.x,firstMark.y-arm);
   ctx.lineTo(firstMark.x,firstMark.y+arm);

   ctx.stroke();
   ctx.restore();
 }
 // 文字工具第一点定位标记
const textFirstMark=pointer?.kind==='textFirst'
  ?pointer.current
  :(mode==='text'&&textStart?textStart:null);

if(textFirstMark){
   const r=Math.max(8,canvas.width/100),arm=r*1.6;

   ctx.save();
   ctx.strokeStyle='#ef3c9b';
   ctx.lineWidth=Math.max(2,canvas.width/500);

   ctx.beginPath();
   ctx.arc(textFirstMark.x,textFirstMark.y,r,0,Math.PI*2);

   ctx.moveTo(textFirstMark.x-arm,textFirstMark.y);
   ctx.lineTo(textFirstMark.x+arm,textFirstMark.y);

   ctx.moveTo(textFirstMark.x,textFirstMark.y-arm);
   ctx.lineTo(textFirstMark.x,textFirstMark.y+arm);

   ctx.stroke();
   ctx.restore();
}
 if(pointer?.kind==='textLeader'&&textStart){
   const q=pointer.current;ctx.save();ctx.strokeStyle=color;ctx.lineWidth=markLineWidth(canvas.width,fontScale);ctx.setLineDash(lineStyle==='dashed'?[6*fontScale,4*fontScale]:[]);ctx.beginPath();ctx.moveTo(textStart.x,textStart.y);ctx.lineTo(q.x,q.y);ctx.stroke();ctx.restore();
 }
 texts.forEach((t,i)=>drawTextItem(t,i===selectedText));
 $('valueBar').value=selected>=0?`${dims[selected].value}`:'—';
 if(currentPhotoIndex>=0&&photos[currentPhotoIndex]){
  photos[currentPhotoIndex].dims=JSON.parse(JSON.stringify(dims));
  photos[currentPhotoIndex].texts=JSON.parse(JSON.stringify(texts));
  photos[currentPhotoIndex].shapes=JSON.parse(JSON.stringify(shapes));
 }
}
function drawLabelPlateOn(target,x,y,text,fs,color,rotation=0){
 target.save();
 target.translate(x,y);
 target.rotate(rotation);
 target.font=`bold ${fs}px Arial,sans-serif`;
 const tw=target.measureText(text).width,pad=fs*.32,h=fs*1.45;
 const plate=labelStyle==='white'?'rgba(255,255,255,.82)':labelStyle==='blue'?'rgba(40,120,240,.72)':labelStyle==='black'?'rgba(0,0,0,.72)':'transparent';
 if(labelStyle!=='none'){
   target.fillStyle=plate;
   target.fillRect(-tw/2-pad,-h/2,tw+pad*2,h);
 }
 target.fillStyle=color;
 target.textAlign='center';
 target.textBaseline='middle';
 target.fillText(text,0,0);
 target.restore();
}
function drawLabelPlate(x,y,text,fs,color,rotation=0){
 drawLabelPlateOn(ctx,x,y,text,fs,color,rotation);
}

// 尺寸标注只保留一套绘制逻辑：屏幕和导出都调用本函数
function drawDimOn(target,d,sel,w){
 const dx=d.x2-d.x1,dy=d.y2-d.y1,len=Math.hypot(dx,dy)||1;
 const nx=-dy/len,ny=dx/len,offset=d.offset||0;
 const ax=d.x1+nx*offset,ay=d.y1+ny*offset;
 const bx=d.x2+nx*offset,by=d.y2+ny*offset;
 // 长度标注跟随全局字号倍率

 const scale=fontScale;

 target.save();
 target.strokeStyle=d.color;
 target.fillStyle=d.color;
 // 选中时只显示控制点，不额外加粗，保证编辑画面与导出线宽一致
 target.lineWidth=markLineWidth(w,scale);
 target.setLineDash(lineStyle==='dashed'?[7*scale,5*scale]:[]);
 target.beginPath();
 target.moveTo(ax,ay);
 target.lineTo(bx,by);
 target.stroke();
 target.setLineDash([]);

 const head=markArrowSize(w,scale),a=Math.atan2(by-ay,bx-ax);
 function endpoint(px,py,ang){
   if(arrowStyle==='arrow'){
     target.beginPath();
     target.moveTo(px,py);
     target.lineTo(px-head*Math.cos(ang-.45),py-head*Math.sin(ang-.45));
     target.lineTo(px-head*Math.cos(ang+.45),py-head*Math.sin(ang+.45));
     target.closePath();
     target.fill();
   }else if(arrowStyle==='tick'){
     const tx=-Math.sin(ang),ty=Math.cos(ang);
     target.beginPath();
     target.moveTo(px-tx*head*.7,py-ty*head*.7);
     target.lineTo(px+tx*head*.7,py+ty*head*.7);
     target.stroke();
   }else{
     target.beginPath();
     target.arc(px,py,Math.max(2.5,head*.34),0,Math.PI*2);
     target.fill();
   }
 }
 endpoint(ax,ay,a+Math.PI);
 endpoint(bx,by,a);

 target.setLineDash(lineStyle==='dashed'?[7*scale,5*scale]:[]);
 target.beginPath();
 target.moveTo(d.x1,d.y1);
 target.lineTo(ax,ay);
 target.moveTo(d.x2,d.y2);
 target.lineTo(bx,by);
 target.stroke();
 target.setLineDash([]);

 const mx=(ax+bx)/2,my=(ay+by)/2;
 const label=`${d.value??''}`,fs=dimensionFontSize(w,scale);
 const tx=mx+nx*(d.textOffset||0),ty=my+ny*(d.textOffset||0);
 let rot=a;
 if(rot>Math.PI/2||rot< -Math.PI/2)rot+=Math.PI;
 if(label)drawLabelPlateOn(target,tx,ty,label,fs,d.color,rot);

// 选中控制点：取消中间文字控制点，两侧端点放大1.5倍
// 控制点仅用于编辑，不写入导出图片
if(sel){
  // 图片标识长度标注两侧绿色控制点
  photoControl('draw',{target,point:{x:d.x1,y:d.y1},width:w});
  photoControl('draw',{target,point:{x:d.x2,y:d.y2},width:w});
}
 target.restore();
}
function drawDim(d,sel){
 drawDimOn(ctx,d,sel,canvas.width);
}

// 图形绘制线型只作用于直线、圆形和矩形，不改变长度及文字标注。
// 选中时，在图形轮廓外增加白色半透明包围层，向外扩大8像素。
function traceGraphicShape(target,shape){
 target.beginPath();
 if(shape.type==='doodle'&&Array.isArray(shape.points)&&shape.points.length){target.moveTo(shape.points[0].x,shape.points[0].y);for(let i=1;i<shape.points.length;i++)target.lineTo(shape.points[i].x,shape.points[i].y);return;}
 target.beginPath();
 if(shape.type==='line'){
   target.moveTo(shape.x1,shape.y1);
   target.lineTo(shape.x2,shape.y2);
 }else if(shape.type==='circle'){
   // 第一点击位置作为圆形左上角，第二点作为右下角
   const left=Math.min(shape.x1,shape.x2);
   const top=Math.min(shape.y1,shape.y2);
   const width=Math.abs(shape.x2-shape.x1);
   const height=Math.abs(shape.y2-shape.y1);
   // 取较短边作为直径，保证绘制的是正圆
   const diameter=Math.min(width,height);
   const radius=diameter/2;
   target.arc(left+radius,top+radius,radius,0,Math.PI*2);
 }else if(shape.type==='rect'){
   target.rect(
     Math.min(shape.x1,shape.x2),
     Math.min(shape.y1,shape.y2),
     Math.abs(shape.x2-shape.x1),
     Math.abs(shape.y2-shape.y1)
   );
 }
}
// ==================================================
// 图片标识公共控制点：绘制、命中检测、拖动共用同一套尺寸
// 所有坐标均使用原图像素坐标；触控范围包含整个可视控制点
// ==================================================
function controlPointRadius(w=canvas.width){
 return Math.max(PHOTO_SIZE.CONTROL_POINT_BASE,w/90)*PHOTO_SIZE.CONTROL_POINT_SCALE;
}
function controlPointHitRadius(w=canvas.width){
 return controlPointRadius(w)+Math.max(PHOTO_SIZE.CONTROL_POINT_HIT_BASE,w*PHOTO_SIZE.CONTROL_POINT_HIT_SCALE);
}
function drawPhotoControlPoint(target,p,w=canvas.width){
 if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
 const r=controlPointRadius(w);
 target.save();
 target.beginPath();
 target.arc(p.x,p.y,r,0,Math.PI*2);
 target.fillStyle='rgba(40,190,105,.28)';
 target.fill();
 target.lineWidth=Math.max(2,w/500)*2.5;
 target.strokeStyle='rgba(20,150,75,.85)';
 target.stroke();
 target.restore();
}
function drawShapeControlPoints(shape){
 const pts=shape.type==='doodle'&&Array.isArray(shape.points)
  ?[shape.points[0],shape.points[shape.points.length-1]]
  :[{x:shape.x1,y:shape.y1},{x:shape.x2,y:shape.y2}];
 pts.filter(Boolean).forEach(p=>photoControl('draw',{target:ctx,point:p,width:canvas.width}));
}
// 在一个公共入口中检测所有标注控制点，返回统一的拖动描述
function findControlPoint(p){
 let best=null,bestDistance=Infinity;
 const limit=controlPointHitRadius(canvas.width);
 const add=(type,index,handle,x,y)=>{
  if(!Number.isFinite(x)||!Number.isFinite(y))return;
  const distance=Math.hypot(p.x-x,p.y-y);
  if(distance<=limit&&distance<bestDistance){
   bestDistance=distance;
   best={type,index,handle,distance};
  }
 };
 // 从后向前检测，重叠时优先处理最后添加的文字
 for(let i=texts.length-1;i>=0;i--){
  const t=texts[i];
  if(Number.isFinite(t.anchorX)&&Number.isFinite(t.anchorY))add('textAnchor',i,0,t.anchorX,t.anchorY);
  add('textPosition',i,0,t.x,t.y);
 }
 for(let i=dims.length-1;i>=0;i--){
  const d=dims[i];
  add('dimension',i,0,d.x1,d.y1);
  add('dimension',i,1,d.x2,d.y2);
 }
 for(let i=shapes.length-1;i>=0;i--){
  const shape=shapes[i];
  if(shape.type==='doodle'&&Array.isArray(shape.points)&&shape.points.length){
   const last=shape.points.length-1;
   add('shape',i,0,shape.points[0].x,shape.points[0].y);
   add('shape',i,1,shape.points[last].x,shape.points[last].y);
  }else{
   add('shape',i,0,shape.x1,shape.y1);
   add('shape',i,1,shape.x2,shape.y2);
  }
 }
 return best;
}
// 公共控制点入口：绘制、命中、拖动全部由此分发，避免各工具各写一套逻辑
function photoControl(action,data){
 if(action==='draw'){
  drawPhotoControlPoint(data.target,data.point,data.width||canvas.width);
  return true;
 }
 if(action==='hit'){
  return findControlPoint(data);
 }
 if(action==='move'){
  const pointer=data.pointer,p=data.point;
  if(!pointer||pointer.kind!=='controlPointDrag')return false;
  const index=pointer.index,handle=pointer.handle;
  if(pointer.type==='textAnchor'){
   const t=texts[index];if(t){t.anchorX=p.x;t.anchorY=p.y;}
  }else if(pointer.type==='textPosition'){
   const t=texts[index];if(t){t.x=p.x;t.y=p.y;}
  }else if(pointer.type==='dimension'){
   const d=dims[index];
   if(d){if(handle===0){d.x1=p.x;d.y1=p.y;}else{d.x2=p.x;d.y2=p.y;}}
  }else if(pointer.type==='shape'){
   const shape=shapes[index],original=pointer.original;
   if(shape&&original){
    if(shape.type==='doodle'&&Array.isArray(original.points)&&original.points.length){
     const fixed=handle===0?original.points[original.points.length-1]:original.points[0];
     const moving=handle===0?original.points[0]:original.points[original.points.length-1];
     const vx=moving.x-fixed.x,vy=moving.y-fixed.y,wx=p.x-fixed.x,wy=p.y-fixed.y;
     const den=vx*vx+vy*vy||1,a=(vx*wx+vy*wy)/den,b=(vx*wy-vy*wx)/den;
     shape.points=original.points.map(q=>{const x=q.x-fixed.x,y=q.y-fixed.y;return {x:fixed.x+a*x-b*y,y:fixed.y+b*x+a*y};});
    }else if(handle===0){shape.x1=p.x;shape.y1=p.y;}
    else{shape.x2=p.x;shape.y2=p.y;}
   }
  }
  return true;
 }
 return null;
}
function smoothDoodlePoints(points){
 if(!Array.isArray(points)||points.length<4)return points||[];
 let out=points.map(p=>({...p}));
 // 两轮 Chaikin 平滑，保留首尾点，压制手指抖动。
 for(let pass=0;pass<2;pass++){const next=[out[0]];for(let i=0;i<out.length-1;i++){const a=out[i],b=out[i+1];next.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25},{x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75})}next.push(out[out.length-1]);out=next;}
 return out;
}
function drawGraphicShapeOn(target,shape,w,sel=false){
 if(!shape)return;
 const style=graphicLineStyle||'thick-dashed';
 const thick=style.startsWith('thick');
 const scale=thick?PHOTO_SIZE.SHAPE_THICK_SCALE:PHOTO_SIZE.SHAPE_THIN_SCALE;
const shapeLineWidth=markLineWidth(w,scale)*1.8;
 target.save();
 target.lineCap='round';
 target.lineJoin='round';

 // 白色半透明包围层比原图形轮廓向外扩大8像素；只用于编辑预览。
 if(sel){
   target.strokeStyle='rgba(255,255,255,.58)';
   target.lineWidth=shapeLineWidth+16;
   target.setLineDash([]);
   traceGraphicShape(target,shape);
   target.stroke();
 }

 target.strokeStyle=shape.color||color;
 target.lineWidth=shapeLineWidth;
 target.setLineDash(style.endsWith('dashed')?[7*scale,5*scale]:[]);
 traceGraphicShape(target,shape);
 target.stroke();
 target.restore();
}

// 文字标注也只保留一套绘制逻辑，屏幕和导出共用字号、引线和圆点算法
function drawTextItemOn(target,t,sel,w){
 const fs=annotationTextSize(t,w);
 target.save();
 if(Number.isFinite(t.anchorX)&&Number.isFinite(t.anchorY)){
   target.strokeStyle=t.color;
   target.lineWidth=markLineWidth(w,fontScale);
   target.setLineDash(lineStyle==='dashed'?[6*fontScale,4*fontScale]:[]);
   target.beginPath();
   target.moveTo(t.anchorX,t.anchorY);
   target.lineTo(t.x,t.y);
   target.stroke();
   target.setLineDash([]);

   target.beginPath();
target.arc(t.anchorX,t.anchorY,Math.max(2.5,markArrowSize(w,fontScale)*.34),0,Math.PI*2);
   target.fillStyle=t.color;
   target.fill();
 }
 target.font=`bold ${fs}px sans-serif`;
 target.textAlign='center';
 target.textBaseline='middle';
 const textWidth=target.measureText(t.text).width,pad=fs*PHOTO_SIZE.LABEL_PADDING_RATIO,h=fs*PHOTO_SIZE.LABEL_HEIGHT_RATIO;
 if(labelStyle!=='none'){
   target.fillStyle=labelStyle==='blue'?'rgba(40,120,240,.72)':labelStyle==='black'?'rgba(0,0,0,.72)':'rgba(255,255,255,.82)';
   target.fillRect(t.x-textWidth/2-pad,t.y-h/2,textWidth+pad*2,h);
 }
 target.fillStyle=t.color;
 target.fillText(t.text,t.x,t.y);
if(sel){
   // 文字选中扩边框
   target.strokeStyle='rgba(20,150,75,.75)';
   target.lineWidth=2;
   target.strokeRect(
     t.x-textWidth/2-pad-3,
     t.y-h/2-3,
     textWidth+2*pad+6,
     h+6
   );

   // 文字定位控制点
   photoControl('draw',{target,point:{x:t.x,y:t.y},width:w});

   // 引线箭头末端控制点
   if(Number.isFinite(t.anchorX)&&Number.isFinite(t.anchorY)){
     photoControl('draw',{target,point:{x:t.anchorX,y:t.anchorY},width:w});
   }
}
 target.restore();
}
function drawTextItem(t,sel){
 drawTextItemOn(ctx,t,sel,canvas.width);
}

function loadFile(file){if(!file)return Promise.resolve();cacheCurrentPhotoToGallery();closeNumericKeyboard();return new Promise(resolve=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{const scale=PHOTO_SIZE.IMAGE_MAX_HEIGHT/Math.max(1,img.naturalHeight),w=Math.max(1,Math.round(img.naturalWidth*scale)),h=PHOTO_SIZE.IMAGE_MAX_HEIGHT,c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);photoBaseData=c.toDataURL('image/jpeg',PHOTO_SIZE.IMAGE_JPEG_QUALITY);const compressed=new Image();compressed.onload=()=>{photo=compressed;photoName=file.name||'现场照片';dims=[];texts=[];shapes=[];history=[];redoStack=[];mode='idle';$('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');selected=-1;selectedText=-1;selectedShape=-1;editingDimIndex=-1;pendingDim=null;firstPoint=null;textStart=null;pointer=null;hideMagnifier();$('empty').classList.add('hidden');canvas.classList.remove('hidden');$('hint').textContent=`照片已压缩至 ${w}×${h}；点击长度后选择两个端点`;resizeCanvas();addPhotoRecord();URL.revokeObjectURL(url);resolve()};compressed.onerror=()=>{URL.revokeObjectURL(url);toast('图片压缩失败');resolve()};compressed.src=photoBaseData};img.onerror=()=>{URL.revokeObjectURL(url);toast('图片读取失败');resolve()};img.src=url})}
function addPhotoRecord(){const data=exportData();photos.push({name:photoName,base:photoBaseData,data,thumb:data,dims:JSON.parse(JSON.stringify(dims)),texts:JSON.parse(JSON.stringify(texts)),shapes:JSON.parse(JSON.stringify(shapes))});currentPhotoIndex=photos.length-1;renderGallery()}
function cacheCurrentPhotoToGallery(){
 if(!photo||currentPhotoIndex<0||!photos[currentPhotoIndex])return false;
 try{
  const r=photos[currentPhotoIndex];
  // 切换照片/打开系统相册时不再同步重绘并编码整张标注图，避免大图造成界面卡顿。
  // 原图与标注对象分别缓存，重新打开时仍会完整恢复；缩略图沿用上次缓存。
  r.name=photoName;r.base=photoBaseData||r.base;
  r.dims=JSON.parse(JSON.stringify(dims||[]));
  r.texts=JSON.parse(JSON.stringify(texts||[]));
  r.shapes=JSON.parse(JSON.stringify(shapes||[]));
  return true;
 }catch(e){console.error('照片库缓存失败',e);return false}
}
function exportData(){
 const c=document.createElement('canvas');
 c.width=photo.width;
 c.height=photo.height;
 const x=c.getContext('2d');
 x.drawImage(photo,0,0);
 // 仅导出实际标注，不导出编辑用的选中控制点
 dims.forEach(d=>drawDimOn(x,d,false,c.width));
 shapes.forEach(shape=>drawGraphicShapeOn(x,shape,c.width));
 texts.forEach(t=>drawTextItemOn(x,t,false,c.width));
 return c.toDataURL('image/jpeg',.94);
}

function loadPhotoFromRecord(index){
 const p=photos[index];if(!p)return toast('照片记录不存在');
 // 切换到另一张照片前，先把当前照片刚追加的标注合成回照片库，避免切换丢失。
 if(currentPhotoIndex>=0&&currentPhotoIndex!==index)cacheCurrentPhotoToGallery();
 // 优先读取未标注的原图，再把尺寸与文字作为可继续编辑的图层恢复。
 const rawSrc=p.base||p.raw||p.original||p.photo||'';
 const src=rawSrc||p.data||p.thumb;if(!src)return toast('照片数据为空，无法重新加载');
 const hasSeparateAnnotations=!!rawSrc;
 const im=new Image();
 im.onload=()=>{
  try{
   closeNumericKeyboard();
   photo=im;photoBaseData=rawSrc||src;photoName=p.name||'照片';currentPhotoIndex=index;
   // 老记录若只有合成图，则不重复叠加旧标注；仍可在该图片上继续增加新标记。
   dims=hasSeparateAnnotations?JSON.parse(JSON.stringify(p.dims||[])):[];
   texts=hasSeparateAnnotations?JSON.parse(JSON.stringify(p.texts||[])):[];
   shapes=hasSeparateAnnotations?JSON.parse(JSON.stringify(p.shapes||[])):[];
   mode='idle';firstPoint=null;pendingDim=null;selected=-1;selectedText=-1;selectedShape=-1;editingDimIndex=-1;textStart=null;livePoint=null;pointer=null;
   $('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');
   history=[];redoStack=[];
   $('canvas').classList.remove('hidden');$('empty').classList.add('hidden');
   $('hint').textContent='已重新加载照片，可继续添加尺寸标注或文字标记';
   $('gallery').classList.remove('show');
   resizeCanvas();snapshot();render();toast('照片已加载，可继续添加尺寸或标记');
  }catch(err){console.error('照片库重新加载失败',err);toast('照片加载失败，请重新选择');}
 };
 im.onerror=()=>toast('照片读取失败，请重新选择');
 im.src=src;
}
function renderGallery(){
 const grid=$('galleryGrid');grid.replaceChildren();
 photos.forEach((p,i)=>{
  const card=document.getElementById('photoGalleryItemTemplate').content.firstElementChild.cloneNode(true);
  card.dataset.index=String(i);card.title='点击重新加载并继续标注';
  const img=card.querySelector('img');img.src=p.thumb||p.data||p.base||p.raw||p.original||p.photo;img.alt=p.name||`照片${i+1}`;
  const check=card.querySelector('.photo-select');check.dataset.i=String(i);
  const name=card.querySelector('small');name.textContent=p.name||`照片${i+1}`;
  const del=card.querySelector('.photo-delete-btn');del.dataset.deletePhoto=String(i);
  grid.append(card);
 });
}

function batch(){
 const checks=[...root.querySelectorAll('.photo-select:checked')];
 if(!checks.length)return toast('请先勾选需要导出的照片');
 const chosen=checks.map(c=>photos[Number(c.dataset.i)]).filter(Boolean);
 if(!chosen.length)return toast('没有可导出的照片');
 chosen.forEach((p,i)=>setTimeout(()=>downloadData(p.data||p.thumb||p.base,cleanName(p.name)+'_标注.jpg'),i*450));
 toast(`已开始导出 ${chosen.length} 张照片`);
}
$('openGallery').onclick=()=>{
 cacheCurrentPhotoToGallery();
 $('gallery').classList.add('show');renderGallery();
};
$('closeGallery').onclick=()=>$('gallery').classList.remove('show');
$('selectAll').onclick=()=>{
  const boxes=[...root.querySelectorAll('.photo-select')];
  const allChecked=boxes.length&&boxes.every(x=>x.checked);
  boxes.forEach(x=>x.checked=!allChecked);
  $('selectAll').textContent=allChecked?'全选':'取消全选';
};
$('galleryGrid').addEventListener('change',e=>{
 if(e.target.matches('.photo-select')){
  const boxes=[...root.querySelectorAll('.photo-select')];
  $('selectAll').textContent=boxes.length&&boxes.every(x=>x.checked)?'取消全选':'全选';
 }
});
$('galleryGrid').addEventListener('click',e=>{
 const btn=e.target.closest('[data-delete-photo]');
 if(btn){
  const i=Number(btn.dataset.deletePhoto);if(!Number.isInteger(i)||!photos[i])return;
  if(!confirm(`确定删除“${photos[i].name||'这张照片'}”吗？`))return;
  photos.splice(i,1);
  if(currentPhotoIndex===i){currentPhotoIndex=-1;photo=null;photoBaseData='';dims=[];texts=[];shapes=[];$('canvas').classList.add('hidden');$('empty').classList.remove('hidden');}
  else if(currentPhotoIndex>i)currentPhotoIndex--;
  renderGallery();toast('照片已从照片库删除');return;
 }
 if(e.target.closest('.photo-select'))return;
 const card=e.target.closest('.thumb');if(!card)return;
 loadPhotoFromRecord(Number(card.dataset.index));
});
$('batchSave').onclick=batch;
$('deleteSelected').onclick=()=>{const ids=[...root.querySelectorAll('.photo-select:checked')].map(x=>Number(x.dataset.i)).sort((a,b)=>b-a);if(!ids.length)return toast('请先勾选要删除的照片');if(!confirm(`确定删除选中的 ${ids.length} 张照片吗？`))return;ids.forEach(i=>photos.splice(i,1));currentPhotoIndex=-1;photo=null;photoBaseData='';dims=[];texts=[];shapes=[];$('canvas').classList.add('hidden');$('empty').classList.remove('hidden');renderGallery();toast(`已删除 ${ids.length} 张照片`);};
let activeCameraStream=null,cameraDevices=[],selectedCameraId='',defaultCameraId=localStorage.getItem('linuo_default_camera_id')||'';
async function stopCameraPreview(){if(activeCameraStream){activeCameraStream.getTracks().forEach(t=>t.stop());activeCameraStream=null}$('cameraVideo').srcObject=null}
window.addEventListener('pagehide',()=>{if(activeCameraStream){activeCameraStream.getTracks().forEach(t=>t.stop());activeCameraStream=null}});
function renderCameraChoiceButtons(){
 const holder=$('cameraChoiceButtons');if(!holder)return;
 holder.replaceChildren();
 if(!cameraDevices.length){holder.textContent='未检测到可用镜头';return}
 cameraDevices.forEach((device,index)=>{
  const button=document.getElementById('cameraChoiceButtonTemplate').content.firstElementChild.cloneNode(true);
  if(device.deviceId===selectedCameraId)button.classList.add('active');
  button.textContent=String(index+1);button.title=device.label||`摄像头 ${index+1}`;
  button.setAttribute('aria-label',`选择镜头 ${index+1}：${device.label||'摄像头'}`);
  button.onclick=()=>changeCamera(device.deviceId);
  holder.appendChild(button);
 });
}
async function enumerateCameraChoices(){
 if(!navigator.mediaDevices?.getUserMedia){toast('当前浏览器不支持网页摄像头选择');return}
 try{
  if(!activeCameraStream)activeCameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  const all=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');
  const saved=all.find(d=>d.deviceId===defaultCameraId);
  const current=activeCameraStream?.getVideoTracks?.()[0]?.getSettings?.()?.deviceId;
  const rearMain=all.find(d=>d.deviceId!==saved?.deviceId&&/(back|rear|environment|后置|主摄|1x|广角)/i.test(d.label||''));
  const systemMain=rearMain||(current&&current!==saved?.deviceId?all.find(d=>d.deviceId===current):null);
  cameraDevices=[saved,systemMain,...all.filter(d=>d!==saved&&d!==systemMain)].filter(Boolean);
  if(!cameraDevices.length)cameraDevices=all;
  if(!cameraDevices.some(d=>d.deviceId===selectedCameraId))selectedCameraId=(saved||systemMain||cameraDevices[0]||{}).deviceId||current||'';
  renderCameraChoiceButtons();
  $('cameraVideo').srcObject=activeCameraStream;await $('cameraVideo').play().catch(()=>{});
 }catch(err){toast('无法读取摄像头列表：'+(err.message||err))}
}
function setupCameraSettingsFold(){
 const modal=$('cameraModal'),video=$('cameraVideo');if(!modal||!video)return;
 let toggle=$('cameraSettingsFold');
 if(!toggle){toggle=document.getElementById('cameraSettingsFoldTemplate').content.firstElementChild.cloneNode(true);video.parentNode.insertBefore(toggle,video);}
 const targets=[video,modal.querySelector('.camera-choice-wrap'),modal.querySelector('.camera-actions'),$('cameraHelp')].filter(Boolean);
 const setFold=folded=>{targets.forEach(el=>el.style.display=folded?'none':'');toggle.textContent=folded?'摄像头设置（展开）':'摄像头设置（收起）';toggle.dataset.folded=folded?'1':'0';};
 toggle.onclick=()=>setFold(toggle.dataset.folded!=='1');setFold(true);
}
async function openCameraSettings(){
 $('cameraModal').classList.add('show');$('cameraModal').querySelector('.camera-head b').textContent='设置 · 镜头与标注样式';
 $('saveCamera').style.display='';$('captureCamera').style.display='none';$('cameraChoiceButtons').style.display='flex';$('switchCamera').style.display='';$('annotationSettings').classList.remove('hidden');
 $('cameraHelp').textContent='点击数字按钮切换镜头；当前选中的镜头可设为默认镜头。不同手机开放的镜头数量不同。';
 setupCameraSettingsFold();
 await enumerateCameraChoices();
 if(selectedCameraId)await changeCamera(selectedCameraId);
}
async function changeCamera(id=selectedCameraId){
 if(!id)return;
 selectedCameraId=id;renderCameraChoiceButtons();await stopCameraPreview();
 try{
  activeCameraStream=await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:id}},audio:false});
  $('cameraVideo').srcObject=activeCameraStream;await $('cameraVideo').play();
 }catch(e){toast('该镜头无法预览：'+e.message);await enumerateCameraChoices()}
}
$('closeCamera').onclick=async()=>{$('cameraModal').classList.remove('show');await stopCameraPreview()};
$('switchCamera').onclick=()=>{
 if(cameraDevices.length>1){const ix=cameraDevices.findIndex(d=>d.deviceId===selectedCameraId);changeCamera(cameraDevices[(ix+1+cameraDevices.length)%cameraDevices.length].deviceId)}
 else toast('浏览器只提供一个摄像头入口');
};
$('saveCamera').onclick=async()=>{
 const chosen=selectedCameraId;if(!chosen)return toast('请先选择镜头');
 defaultCameraId=chosen;localStorage.setItem('linuo_default_camera_id',defaultCameraId);
 await changeCamera(chosen);await enumerateCameraChoices();toast('默认镜头已保存；下次拍照优先调用');
};
$('settingsBtn').onclick=openCameraSettings;
async function openCameraPicker(){
 if(!navigator.mediaDevices?.getUserMedia){$('cameraInput').click();return}
 try{
  await stopCameraPreview();
  const constraints=defaultCameraId?{deviceId:{exact:defaultCameraId}}:{facingMode:{ideal:'environment'}};
  activeCameraStream=await navigator.mediaDevices.getUserMedia({video:constraints,audio:false});
  const v=$('cameraVideo');v.srcObject=activeCameraStream;await v.play();
  const track=activeCameraStream.getVideoTracks()[0],settings=track.getSettings();
  selectedCameraId=settings.deviceId||selectedCameraId;
  if(defaultCameraId&&settings.deviceId!==defaultCameraId){toast('默认镜头不可用，已改用系统后置镜头');defaultCameraId='';localStorage.removeItem('linuo_default_camera_id')}
  $('cameraModal').classList.add('show');$('cameraModal').querySelector('.camera-head b').textContent='拍摄照片';
  $('saveCamera').style.display='none';$('captureCamera').style.display='';$('cameraChoiceButtons').style.display='none';$('switchCamera').style.display='none';$('annotationSettings').classList.add('hidden');$('cameraHelp').textContent='正在使用设置中保存的默认镜头。';
  // 拍摄流程不必等待枚举全部镜头；默认镜头预览成功即可立即拍摄。
 }catch(err){toast('无法调用所选镜头：'+(err.message||err));await stopCameraPreview();$('cameraInput').click()}
}
$('captureCamera').onclick=async()=>{
 const v=$('cameraVideo');if(!v.videoWidth)return toast('相机尚未准备好');
 const c=document.createElement('canvas'),sc=Math.min(1,PHOTO_SIZE.CAMERA_MAX_EDGE/Math.max(v.videoWidth,v.videoHeight));
 c.width=Math.round(v.videoWidth*sc);c.height=Math.round(v.videoHeight*sc);c.getContext('2d').drawImage(v,0,0,c.width,c.height);
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',PHOTO_SIZE.IMAGE_JPEG_QUALITY));const f=new File([blob],`现场照片_${Date.now()}.jpg`,{type:'image/jpeg'});
 $('cameraModal').classList.remove('show');await stopCameraPreview();await loadFile(f);
};
// 图片按钮：统一选择拍照或从相册导入

// 图片按钮：弹出拍照 / 相册两个小菜单
const sourceBtn = $('sourceBtn');
const sourcePicker = $('sourcePicker');

if(sourceBtn && sourcePicker){

  sourceBtn.onclick = e => {
    e.preventDefault();
    e.stopPropagation();

    $('centerPanPicker')?.classList.add('hidden');
    $('graphicPicker')?.classList.add('hidden');

    sourcePicker.classList.toggle('hidden');
  };

  sourcePicker.querySelectorAll('[data-source]').forEach(btn => {
    btn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();

      const type = btn.dataset.source;
      sourcePicker.classList.add('hidden');

      if(type === 'camera'){
        openCameraPicker();
      }

      if(type === 'album'){
        const input = $('albumInput');
        if(!input)return toast('相册选择控件未加载');

        input.value = '';

        try{
          input.click();
        }catch(err){
          toast('无法打开相册：' + (err.message || err));
        }
      }
    };
  });
}

$('cameraInput').onchange=e=>loadFile(e.target.files[0]);
if($('albumInput'))$('albumInput').onchange=async e=>{const files=[...e.target.files];e.target.value='';if(!files.length)return;toast(`正在读取 ${files.length} 张照片…`);for(const f of files)await loadFile(f);};
function cleanName(n){return (n||'照片').replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|]/g,'_')}

function dataURLtoBlob(data){
 const arr=String(data).split(',');
 const mime=(arr[0].match(/:(.*?);/)||[])[1]||'image/jpeg';
 const bstr=atob(arr[1]||'');
 const u8=new Uint8Array(bstr.length);
 for(let i=0;i<bstr.length;i++)u8[i]=bstr.charCodeAt(i);
 return new Blob([u8],{type:mime});
}

function downloadData(data,name){
 try{
  let url=data,revoke=null;
  if(String(data).startsWith('data:')){
   url=URL.createObjectURL(dataURLtoBlob(data));
   revoke=url;
  }
  const a=document.createElement('a');
  a.href=url;a.download=name;a.rel='noopener';a.style.display='none';
  document.body.appendChild(a);a.click();a.remove();
  if(revoke)setTimeout(()=>URL.revokeObjectURL(revoke),8000);
  return true;
 }catch(e){toast('下载失败：'+(e.message||e));return false}
}

async function saveCurrent(){
 if(!photo)return toast('请先拍照或从相册选择照片');
 let data;
 try{data=exportData()}catch(e){return toast('生成图片失败：'+(e.message||e))}
 if(currentPhotoIndex>=0&&photos[currentPhotoIndex]){
  photos[currentPhotoIndex].data=data;
  photos[currentPhotoIndex].thumb=data;
  photos[currentPhotoIndex].dims=JSON.parse(JSON.stringify(dims));
  photos[currentPhotoIndex].texts=JSON.parse(JSON.stringify(texts));
  photos[currentPhotoIndex].shapes=JSON.parse(JSON.stringify(shapes));
 }
 const name=cleanName(photoName)+'_标注.jpg';
 if(downloadData(data,name))toast('图片已保存到浏览器下载目录：'+name);
}
$('saveBtn').type='button';
$('saveBtn').onclick=saveCurrent;
$('drawBtn').onclick=()=>{if(!photo)return toast('请先拍照或从相册选择照片');closeNumericKeyboard();mode='draw';selectedShape=-1;pendingDim=null;firstPoint=null;pointer=null;$('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');editingDimIndex=-1;hideMagnifier();$('drawBtn').classList.add('active');$('centerPanBtn').classList.remove('active');$('editBtn').classList.remove('active');$('editPanel').classList.remove('show');$('hint').textContent='长度标注：按住滑动选择第一点，松开确定；再按住滑动选择第二点，松开后输入数值';toast('长度标注已启动：选择第一点');};
$('centerPanBtn').onclick=()=>{closeNumericKeyboard();mode='pan';firstPoint=null;pointer=null;$('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');hideMagnifier();$('centerPanBtn').classList.add('active');$('drawBtn').classList.remove('active');$('editBtn').classList.remove('active');$('hint').textContent='移动模式：可拖动照片查看';};
// 删除按钮：弹出删除选中、清空标注两个选项
$('editBtn').onclick=e=>{
  e.preventDefault();
  e.stopPropagation();

  if(!photo)return toast('请先拍照或从相册选择照片');

  closeNumericKeyboard();

  // 关闭其它弹出菜单
  $('sourcePicker')?.classList.add('hidden');
  $('centerPanPicker')?.classList.add('hidden');
  $('graphicPicker')?.classList.add('hidden');

  // 显示或隐藏删除菜单
  $('deletePicker')?.classList.toggle('hidden');
};

// 居中/移动按钮：弹出居中、移动缩放两个选项
const centerPanBtn = $('centerPanBtn');
const centerPanPicker = $('centerPanPicker');

if(centerPanBtn && centerPanPicker){

  centerPanBtn.onclick = e => {
    e.preventDefault();
    e.stopPropagation();

    if(!photo)return toast('请先选择照片');

    $('sourcePicker')?.classList.add('hidden');
    $('graphicPicker')?.classList.add('hidden');

    centerPanPicker.classList.toggle('hidden');
  };

  centerPanPicker.querySelectorAll('[data-view]').forEach(btn => {

    btn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();

      if(!photo)return toast('请先选择照片');

      const type = btn.dataset.view;

      closeNumericKeyboard();

      centerPanPicker.classList.add('hidden');

      $('graphicBtn')?.classList.remove('active');
      $('graphicPicker')?.classList.add('hidden');

      $('drawBtn').classList.remove('active');
      $('editBtn').classList.remove('active');
      $('editPanel').classList.remove('show');

      selectedShape = -1;
      pointer = null;
	  panTouchPoints.clear();
      firstPoint = null;
      pendingDim = null;

      hideMagnifier();

      if(type === 'center'){

        // 恢复照片初始居中状态
        view = {
          scale: 1,
          x: 0,
          y: 0
        };

        mode = 'idle';

        resizeCanvas();

        canvas.style.transform = 'translate(0px, 0px) scale(1)';

        centerPanBtn.classList.remove('active');

        $('hint').textContent = '照片已恢复居中状态';

        toast('照片已居中');

      }else{

        // 进入照片移动模式，不重置当前缩放比例和位置
        mode = 'pan';

        centerPanBtn.classList.add('active');

        $('hint').textContent = '移动模式：拖动照片调整位置，可使用双指缩放';

        toast('移动模式已启动');
      }

      render();
    };
  });
}

function pos(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
function setKey(v){
 const val=String(v||'').slice(0,9)||'0';
 $('valueInput').value=val;
 if(pendingDim){pendingDim.value=val;render()}
 else if(editingDimIndex>=0&&dims[editingDimIndex]){dims[editingDimIndex].value=val;render()}
}
function confirmNumeric(){
 if(pendingDim){
  snapshot();pendingDim.value=$('valueInput').value||pendingDim.value||'0';dims.push(pendingDim);selected=dims.length-1;selectedText=-1;pendingDim=null;firstPoint=null;mode='idle';$('drawBtn').classList.remove('active');render();hideMagnifier();$('hint').textContent='本条尺寸已确认。点击“长度”命令可添加下一条';closeNumericKeyboard();toast('尺寸已确认');
 }else if(editingDimIndex>=0){editingDimIndex=-1;render();closeNumericKeyboard();toast('尺寸文字已更新')}
 else toast('请先选择尺寸线的两个端点');
}
function showMagnifier(p){
 const m=$('magnifier'),mx=m.getContext('2d'),src=46;
 m.style.display='block';mx.clearRect(0,0,220,220);
 const sx=Math.max(0,Math.min(canvas.width-src,p.x-src/2)),sy=Math.max(0,Math.min(canvas.height-src,p.y-src/2));
 mx.drawImage(canvas,sx,sy,src,src,0,0,220,220);
 mx.strokeStyle='#ef3c9b';mx.lineWidth=3;mx.beginPath();mx.moveTo(110,0);mx.lineTo(110,220);mx.moveTo(0,110);mx.lineTo(220,110);mx.stroke();
 mx.beginPath();mx.arc(110,110,8,0,Math.PI*2);mx.stroke();
}
function hideMagnifier(){$('magnifier').style.display='none'}
function openDimValueEditor(index){
 if(index<0||!dims[index])return;
 snapshot();selected=index;editingDimIndex=index;setKey(String(dims[index].value));
 openNumericKeyboard(String(dims[index].value));
 $('hint').textContent='正在编辑尺寸文字：输入数字后点击确认';
 render();
}
async function openTextEditor(index){
 if(index<0||!texts[index])return;
 const value=window.LinuoDialog?await window.LinuoDialog.input('编辑文字内容','请输入标注文字',texts[index].text):null;
 if(value===null)return;
 snapshot();texts[index].text=value;selectedText=index;render();
}
function pos(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
function nearestText(p){
 let hit=-1,best=Infinity;
 texts.forEach((t,i)=>{const fs=annotationTextSize(t,canvas.width),w=Math.max(fs*2,ctx.measureText(t.text).width+fs),d=Math.hypot(p.x-t.x,p.y-t.y);if(d<best&&d<Math.max(32,w*.65)){best=d;hit=i}});
 return hit;
}
// 长度标注文字中心仅用于长按修改数值，不作为拖动控制点
function nearestDimLabel(p){
 let hit=-1,best=Infinity;
 dims.forEach((d,i)=>{
  const dx=d.x2-d.x1,dy=d.y2-d.y1,len=Math.hypot(dx,dy)||1;
  const nx=-dy/len,ny=dx/len;
  const mx=(d.x1+d.x2)/2+nx*(d.textOffset||0);
  const my=(d.y1+d.y2)/2+ny*(d.textOffset||0);
  const distance=Math.hypot(p.x-mx,p.y-my);
  if(distance<best){best=distance;hit=i;}
 });
 return {hit,best};
}
function graphicPointToSegmentDistance(p,x1,y1,x2,y2){
 const dx=x2-x1,dy=y2-y1;
 const t=Math.max(0,Math.min(1,((p.x-x1)*dx+(p.y-y1)*dy)/(dx*dx+dy*dy||1)));
 return Math.hypot(p.x-(x1+t*dx),p.y-(y1+t*dy));
}
function nearestGraphicShape(p){
 let hit=-1,best=Infinity;
 // 从最后绘制的图形开始检测，重叠时优先选中最上层图形。
 for(let i=shapes.length-1;i>=0;i--){
   const shape=shapes[i];
   let distance=Infinity;
   if(shape.type==='doodle'&&Array.isArray(shape.points)){
     for(let j=1;j<shape.points.length;j++)distance=Math.min(distance,graphicPointToSegmentDistance(p,shape.points[j-1].x,shape.points[j-1].y,shape.points[j].x,shape.points[j].y));
   }else if(shape.type==='line'){
     distance=graphicPointToSegmentDistance(p,shape.x1,shape.y1,shape.x2,shape.y2);
   }else if(shape.type==='circle'){
     const left=Math.min(shape.x1,shape.x2);
     const top=Math.min(shape.y1,shape.y2);
     const diameter=Math.min(Math.abs(shape.x2-shape.x1),Math.abs(shape.y2-shape.y1));
     const radius=diameter/2;
     const cx=left+radius,cy=top+radius;
     distance=Math.abs(Math.hypot(p.x-cx,p.y-cy)-radius);
   }else if(shape.type==='rect'){
     const left=Math.min(shape.x1,shape.x2);
     const top=Math.min(shape.y1,shape.y2);
     const right=Math.max(shape.x1,shape.x2);
     const bottom=Math.max(shape.y1,shape.y2);
     distance=Math.min(
       graphicPointToSegmentDistance(p,left,top,right,top),
       graphicPointToSegmentDistance(p,right,top,right,bottom),
       graphicPointToSegmentDistance(p,right,bottom,left,bottom),
       graphicPointToSegmentDistance(p,left,bottom,left,top)
     );
   }
// 两个端点也允许直接选中
const endpointDistance=shape.type==='doodle'&&Array.isArray(shape.points)&&shape.points.length?Math.min(Math.hypot(p.x-shape.points[0].x,p.y-shape.points[0].y),Math.hypot(p.x-shape.points[shape.points.length-1].x,p.y-shape.points[shape.points.length-1].y)):Math.min(Math.hypot(p.x-shape.x1,p.y-shape.y1),Math.hypot(p.x-shape.x2,p.y-shape.y2));
distance=Math.min(distance,endpointDistance);

if(distance<best){best=distance;hit=i;}
 }
 const hitLimit=Math.max(16,canvas.width*.018);
 return {hit:best<=hitLimit?hit:-1,best};
}
function stopDoodleContinuous(){
 if(doodleIdleTimer){clearTimeout(doodleIdleTimer);doodleIdleTimer=null;}
 if(mode==='shape-doodle'&&!pointer){mode='idle';$('graphicBtn')?.classList.remove('active');hideMagnifier();$('hint').textContent='涂鸦已停止；点击绘图可重新选择工具';render();}
}
function resetDoodleIdleTimer(){
 if(doodleIdleTimer){clearTimeout(doodleIdleTimer);doodleIdleTimer=null;}
 doodleIdleTimer=setTimeout(()=>{doodleIdleTimer=null;if(mode==='shape-doodle'&&!pointer){mode='idle';$('graphicBtn')?.classList.remove('active');hideMagnifier();$('hint').textContent='涂鸦已停止（1秒无操作自动结束）';toast('涂鸦连续绘制已结束');render();}},1000);
}

canvas.addEventListener('pointerdown',e=>{
 if(!photo)return;
 const p=pos(e);

if(mode==='pan'){
   if(e.pointerType==='touch'){
     e.preventDefault();

     // 记录当前手指
     panTouchPoints.set(e.pointerId,{
       x:e.clientX,
       y:e.clientY
     });

     canvas.setPointerCapture(e.pointerId);

     const points=Array.from(panTouchPoints.values());

     if(points.length>=2){

       const a=points[0],b=points[1];
       const rect=canvas.getBoundingClientRect();

       // 初始化双指缩放
       pointer={
         kind:'pinch',
         startDistance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),
         startScale:view.scale,
         startMid:{
           x:(a.x+b.x)/2,
           y:(a.y+b.y)/2
         },
         startCenter:{
           x:rect.left+rect.width/2,
           y:rect.top+rect.height/2
         },
         startX:view.x,
         startY:view.y
       };

     }else{

       // 单指移动
       pointer={
         kind:'pan',
         pointerId:e.pointerId,
         x:e.clientX,
         y:e.clientY,
         ox:view.x,
         oy:view.y,
         moved:false
       };
     }

     return;
   }

   // 鼠标移动保持原来的功能
   pointer={
     kind:'pan',
     pointerId:e.pointerId,
     x:e.clientX,
     y:e.clientY,
     ox:view.x,
     oy:view.y,
     moved:false
   };

   canvas.setPointerCapture(e.pointerId);
   return;
}

 if(mode==='draw'){
   if(pendingDim){
     pendingDim.x2=p.x;pendingDim.y2=p.y;
     pointer={kind:'drawSecond',current:p,fromPending:true};livePoint=p;
     canvas.setPointerCapture(e.pointerId);
     $('hint').textContent='已放下第二点：点击或拖动可调整第二点位置，确认数值后完成标注';
     render();showMagnifier(p);return;
   }
   if(!firstPoint){

     // 第一端点先进入预览状态，松开手指才确定
     pointer={
       kind:'drawFirst',
       current:p
     };

     livePoint=p;

     // 捕获手指，保证滑出照片边缘仍然能够接收移动事件
     canvas.setPointerCapture(e.pointerId);

     $('hint').textContent='滑动选择第一点，右上角放大镜同步定位；松开手指确定第一点';

     render();
     showMagnifier(p);
     return;
   }
   pointer={kind:'drawSecond',current:p};livePoint=p;canvas.setPointerCapture(e.pointerId);render();showMagnifier(p);return;
 }
if(mode==='shape-doodle'){
   if(doodleIdleTimer){clearTimeout(doodleIdleTimer);doodleIdleTimer=null;}
   snapshot();pointer={kind:'doodleDraw',points:[p],last:p};canvas.setPointerCapture(e.pointerId);render();return;
 }
if(mode.startsWith('shape-')){
   if(!firstPoint){
     pointer={kind:'shapeFirst',current:p};
     canvas.setPointerCapture(e.pointerId);
     $('hint').textContent='按住并拖动选择图形第一点，松开确定；再按住拖动选择第二点';
     render();showMagnifier(p);return;
   }
   pointer={kind:'shapeSecond',current:p};
   canvas.setPointerCapture(e.pointerId);
   $('hint').textContent='第一点已确定：按住并拖动选择图形第二点，松开完成绘制';
   render();showMagnifier(p);return;
 }
 if(mode==='text'){

   // 第一点：按住滑动预览，松开才确定
   if(!textStart){

     pointer={
       kind:'textFirst',
       current:p
     };

     canvas.setPointerCapture(e.pointerId);

     $('hint').textContent='按住滑动选择文字引线第一点，放大镜同步跟随；松开确定第一点';

     render();
     showMagnifier(p);
     return;
   }

   // 第二点：选择文字放置位置
   pointer={
     kind:'textLeader',
     current:p
   };

   canvas.setPointerCapture(e.pointerId);

   $('hint').textContent='第一点已确定：按住滑动选择文字位置，松开后输入文字';

   render();
   showMagnifier(p);
   return;
}
// 公共控制点优先命中：可视圆点的整个范围及外扩触控区均可拖动
const controlHit=photoControl('hit',p);
if(controlHit){
  selected=-1;
  selectedText=-1;
  selectedShape=-1;

  if(controlHit.type==='textAnchor'||controlHit.type==='textPosition'){
    selectedText=controlHit.index;
  }else if(controlHit.type==='dimension'){
    selected=controlHit.index;
  }else if(controlHit.type==='shape'){
    selectedShape=controlHit.index;
  }

  pointer={
    kind:'controlPointDrag',
    type:controlHit.type,
    index:controlHit.index,
    handle:controlHit.handle,
    start:p,
    moved:false,
    snapshotTaken:false,
    original:controlHit.type==='shape'?JSON.parse(JSON.stringify(shapes[controlHit.index])):null
  };
  canvas.setPointerCapture(e.pointerId);
  render();
  return;
}

const textHit=nearestText(p);
if(textHit>=0){
  selectedText=textHit;selected=-1;selectedShape=-1;
  pointer={kind:'textHold',index:textHit,start:p,last:p,moved:false,snapshotTaken:false};
  longPressFired=false;
  longPressTimer=setTimeout(()=>{if(pointer?.kind==='textHold'&&!pointer.moved){longPressFired=true;pointer=null;openTextEditor(textHit)}},560);
  render();canvas.setPointerCapture(e.pointerId);return;
}
 const dimLabelHit=nearestDimLabel(p);
 if(dimLabelHit.hit>=0&&dimLabelHit.best<Math.max(28,canvas.width*.035)){
   selected=dimLabelHit.hit;selectedText=-1;selectedShape=-1;
   pointer={kind:'dimLabelHold',index:dimLabelHit.hit,start:p,last:p,moved:false};
   longPressFired=false;
   longPressTimer=setTimeout(()=>{
     if(pointer?.kind==='dimLabelHold'&&!pointer.moved){
       longPressFired=true;pointer=null;openDimValueEditor(dimLabelHit.hit);
     }
   },560);
   canvas.setPointerCapture(e.pointerId);render();return;
 }
 const shapePick=nearestGraphicShape(p);
if(shapePick.hit>=0){
   const shape=shapes[shapePick.hit];

   // 两端控制点已由 findControlPoint() 优先接管；此处只处理图形整体移动。
   const endpoint=-1;
   selectedShape=shapePick.hit;
   selected=-1;
   selectedText=-1;

   pointer={
     kind:'shapeMove',
     index:shapePick.hit,
     endpoint:endpoint,
     start:p,
     moved:false,
     snapshotTaken:false,
     original:{
       x1:shape.x1,
       y1:shape.y1,
       x2:shape.x2,
       y2:shape.y2,
       points:shape.type==='doodle'?shape.points.map(q=>({...q})):null
     }
   };

   canvas.setPointerCapture(e.pointerId);
   render();

   $('hint').textContent=shape.type==='doodle'?'拖动涂鸦两端绿色控制点可缩放，拖动其他位置可整体移动':'拖动端点可调整图形，拖动其他位置可整体移动';
   return;
}

 selectedShape=-1;
 let lineHit=-1,lineBest=Infinity;
 dims.forEach((d,i)=>{const dx=d.x2-d.x1,dy=d.y2-d.y1,t=Math.max(0,Math.min(1,((p.x-d.x1)*dx+(p.y-d.y1)*dy)/(dx*dx+dy*dy||1))),dd=Math.hypot(p.x-d.x1-t*dx,p.y-d.y1-t*dy);if(dd<lineBest){lineBest=dd;lineHit=i}});
 selected=lineBest<canvas.width*.035?lineHit:-1;selectedText=-1;selectedShape=-1;render();
});
canvas.addEventListener('pointermove',e=>{
 if(!photo)return;
 const p=pos(e);

if(mode==='pan' && e.pointerType==='touch' && panTouchPoints.has(e.pointerId)){

   // 更新当前手指的位置
   panTouchPoints.set(e.pointerId,{
     x:e.clientX,
     y:e.clientY
   });

   // 双指缩放
   if(pointer?.kind==='pinch' && panTouchPoints.size>=2){

     const points=Array.from(panTouchPoints.values());

     const a=points[0];
     const b=points[1];

     // 当前双指距离
     const distance=Math.max(
       1,
       Math.hypot(b.x-a.x,b.y-a.y)
     );

     // 当前双指中心
     const mid={
       x:(a.x+b.x)/2,
       y:(a.y+b.y)/2
     };

     // 计算新缩放比例
     const nextScale=Math.max(
       1,
       Math.min(
         4,
         pointer.startScale*distance/pointer.startDistance
       )
     );

     const ratio=nextScale/pointer.startScale;

     // 以双指中心作为缩放中心
     view.x=
       pointer.startX+
       (mid.x-pointer.startMid.x)+
       (1-ratio)*(pointer.startMid.x-pointer.startCenter.x);

     view.y=
       pointer.startY+
       (mid.y-pointer.startMid.y)+
       (1-ratio)*(pointer.startMid.y-pointer.startCenter.y);

     view.scale=nextScale;

     applyView();

   }else if(pointer?.kind==='pan' && pointer.pointerId===e.pointerId){

     // 单指移动；移动距离超过阈值后不再按双击手势处理。
     if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>8)pointer.moved=true;
     view.x=pointer.ox+(e.clientX-pointer.x);
     view.y=pointer.oy+(e.clientY-pointer.y);

     applyView();
   }

   return;
}

// 鼠标移动保持原来的处理
if(pointer?.kind==='pan'){
   if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>8)pointer.moved=true;
   view.x=pointer.ox+(e.clientX-pointer.x);
   view.y=pointer.oy+(e.clientY-pointer.y);
   applyView();
   return;
}


 // 第一端点跟随手指实时移动
 if(pointer?.kind==='drawFirst'){
   pointer.current=p;
   livePoint=p;

   // 刷新第一点预览
   render();

   // 放大镜同步跟随当前手指位置
   showMagnifier(p);
   return;
 }

 if(pointer?.kind==='drawSecond'){
   pointer.current=p;livePoint=p;
   if(pointer.fromPending&&pendingDim){pendingDim.x2=p.x;pendingDim.y2=p.y}
   render();showMagnifier(p);return;
 }
 // 图形绘制第一、第二点实时跟随手指。
 if(pointer?.kind==='shapeFirst'||pointer?.kind==='shapeSecond'){
   pointer.current=p;
   render();showMagnifier(p);return;
 }
 // 文字第一点实时跟随手指
if(pointer?.kind==='textFirst'){
   pointer.current=p;
   livePoint=p;

   render();
   showMagnifier(p);
   return;
}
 if(pointer?.kind==='textLeader'){
   pointer.current=p;render();showMagnifier(p);return;
 }
 // 所有控制点统一通过公共函数执行拖动
 if(pointer?.kind==='controlPointDrag'){
   const moved=Math.hypot(p.x-pointer.start.x,p.y-pointer.start.y);
   if(moved>Math.max(3,canvas.width*.002)){
     pointer.moved=true;
     if(!pointer.snapshotTaken){snapshot();pointer.snapshotTaken=true;}
     photoControl('move',{pointer,point:p});
     pointer.last=p;render();showMagnifier(p);
   }
   return;
 }

// 长度标注文字只允许长按修改数值，不允许拖动改变文字位置
 if(pointer?.kind==='dimLabelHold'){
   const moved=Math.hypot(p.x-pointer.start.x,p.y-pointer.start.y);
   if(moved>Math.max(5,canvas.width*.004)){
     pointer.moved=true;
     if(longPressTimer){
       clearTimeout(longPressTimer);
       longPressTimer=null;
     }
   }
   return;
 }

 // 已有直线、圆形、矩形统一支持按住拖动整体移动
 if(pointer?.kind==='doodleDraw'){
   const pts=pointer.points,last=pts[pts.length-1];if(Math.hypot(p.x-last.x,p.y-last.y)>Math.max(2,canvas.width/700))pts.push(p);pointer.last=p;render();return;
 }
 if(pointer?.kind==='shapeMove'){
   const dx=p.x-pointer.start.x;
   const dy=p.y-pointer.start.y;

   if(Math.hypot(dx,dy)>Math.max(4,canvas.width*.004)){
     pointer.moved=true;

     // 开始移动时只记录一次撤销快照
     if(!pointer.snapshotTaken){
       snapshot();
       pointer.snapshotTaken=true;
     }

     const shape=shapes[pointer.index];

if(shape){
   if(shape.type==='doodle'&&Array.isArray(shape.points)){
     const original=pointer.original.points||[];
     if(pointer.endpoint===0||pointer.endpoint===1){
       const fixed=pointer.endpoint===0?original[original.length-1]:original[0];
       const moving=pointer.endpoint===0?original[0]:original[original.length-1];
       const vx=moving.x-fixed.x,vy=moving.y-fixed.y,wx=p.x-fixed.x,wy=p.y-fixed.y;
       const den=vx*vx+vy*vy||1, a=(vx*wx+vy*wy)/den, b=(vx*wy-vy*wx)/den;
       shape.points=original.map(q=>{const x=q.x-fixed.x,y=q.y-fixed.y;return {x:fixed.x+a*x-b*y,y:fixed.y+b*x+a*y};});
     }else shape.points=original.map(q=>({x:q.x+dx,y:q.y+dy}));
   }else if(pointer.endpoint===0){

     // 移动第一个端点
     shape.x1=pointer.original.x1+dx;
     shape.y1=pointer.original.y1+dy;

   }else if(pointer.endpoint===1){

     // 移动第二个端点
     shape.x2=pointer.original.x2+dx;
     shape.y2=pointer.original.y2+dy;

   }else{

     // 没有选中端点，整体移动
     shape.x1=pointer.original.x1+dx;
     shape.y1=pointer.original.y1+dy;
     shape.x2=pointer.original.x2+dx;
     shape.y2=pointer.original.y2+dy;
   }

   render();
   showMagnifier(p);
}
   }
   return;
 }
});

canvas.addEventListener('pointerup',async e=>{


 if(mode==='pan' && e.pointerType==='touch' && panTouchPoints.has(e.pointerId)){

   const wasTap=pointer?.kind==='pan' && pointer.pointerId===e.pointerId && !pointer.moved &&
     Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<=12;
   // 删除已经松开的手指
   panTouchPoints.delete(e.pointerId);

   if(wasTap){
     const now=performance.now();
     if(lastPanTap && now-lastPanTap.time<=360 && Math.hypot(e.clientX-lastPanTap.x,e.clientY-lastPanTap.y)<=34){
       lastPanTap=null;
       lastTouchZoomAt=now;
       pointer=null;
       panTouchPoints.clear();
       zoomPhotoAt(e.clientX,e.clientY);
       return;
     }
     lastPanTap={time:now,x:e.clientX,y:e.clientY};
   }else{
     lastPanTap=null;
   }

   const remaining=Array.from(panTouchPoints.entries());
   if(remaining.length===1){
     // 剩余一根手指，自动切换为单指移动
     const [id,p0]=remaining[0];
     pointer={kind:'pan',pointerId:id,x:p0.x,y:p0.y,ox:view.x,oy:view.y,moved:true};
   }else{
     pointer=null;
   }
   return;
 }

 const p=pos(e),old=pointer;

 if(longPressTimer){clearTimeout(longPressTimer);longPressTimer=null}
 // 第一端点：手指松开时正式确定
 if(old?.kind==='drawFirst'){

   // 以松开瞬间的坐标作为最终第一点
   firstPoint=p;
   livePoint=p;
   pointer=null;

   $('hint').textContent='第一点已确定：按住并拖动选择第二点，右上角放大镜辅助定位，松开完成';

   render();

   // 保留放大镜，继续辅助第二点定位
   showMagnifier(p);

   return;
 }

 if(old?.kind==='drawSecond'){
   if(old.fromPending){
     pendingDim.x2=p.x;pendingDim.y2=p.y;pointer=null;
     render();showMagnifier(p);return;
   }
   pendingDim={x1:firstPoint.x,y1:firstPoint.y,x2:p.x,y2:p.y,value:'0',color,offset:0,textOffset:0};
   firstPoint=null;pointer=null;$('valueInput').value='0';
   $('hint').textContent='输入数值后点击确认；确认前再次点击照片可调整第二点';render();showMagnifier(p);openNumericKeyboard('0');return;
 }
 if(old?.kind==='doodleDraw'){
   const pts=smoothDoodlePoints(old.points||[]);
   if(pts.length>=2){shapes.push({type:'doodle',points:pts,color});selectedShape=shapes.length-1;selected=-1;selectedText=-1;}
   pointer=null;hideMagnifier();render();
   $('hint').textContent='连续涂鸦中：可继续按住绘制；1秒无操作自动结束。选中涂鸦可拖动整体或拖动两端控制点缩放';
   resetDoodleIdleTimer();toast('涂鸦已添加，可继续绘制');return;
 }
 // 图形第一点：松开后锁定起点。
 if(old?.kind==='shapeFirst'){
   firstPoint=p;pointer=null;livePoint=p;
   $('hint').textContent='图形第一点已确定：再按住并拖动选择第二点，松开完成';
   render();showMagnifier(p);return;
 }
 // 图形第二点：松开后完成当前图形。
 if(old?.kind==='shapeSecond'){
   const type=mode.replace('shape-','');
   snapshot();
   shapes.push({type,x1:firstPoint.x,y1:firstPoint.y,x2:p.x,y2:p.y,color});
   selectedShape=shapes.length-1;selected=-1;selectedText=-1;
   firstPoint=null;pointer=null;mode='idle';
   $('graphicBtn')?.classList.remove('active');
   hideMagnifier();render();
   $('hint').textContent='图形已完成。点击“绘图”可继续选择直线、圆形或矩形';
   toast(type==='line'?'直线已绘制':type==='circle'?'圆形已绘制':'矩形已绘制');
   return;
 }
 // 文字第一点：手指松开正式确定
if(old?.kind==='textFirst'){

   textStart=p;
   livePoint=p;
   pointer=null;

   $('hint').textContent='文字引线第一点已确定：再按住滑动选择文字位置，松开后输入文字';

   render();
   showMagnifier(p);
   return;
}
 if(old?.kind==='textLeader'){
const end=p;
pointer=null;
hideMagnifier();
   const value=window.LinuoDialog?await window.LinuoDialog.input('添加文字标注','请输入标注文字',''):null;
   if(value&&value.trim()){
     snapshot();texts.push({text:value.trim(),x:end.x,y:end.y,anchorX:textStart.x,anchorY:textStart.y,color,size:Math.max(18,canvas.width/55)*fontScale});
     selectedText=texts.length-1;render();toast('文字标注已添加');
   }
   textStart=null;mode='idle';$('editBtn').classList.remove('active');$('hint').textContent='文字已完成。再次点击“文字”命令可添加下一条';return;
 }

 if(old?.kind==='shapeMove'){
   pointer=null;
   hideMagnifier();

   if(old.moved){
     render();
     toast('图形已移动');
   }
   return;
 }

 if(old?.kind==='controlPointDrag'){
   pointer=null;
   hideMagnifier();
   if(old.moved){render();toast('控制点已调整');}
   return;
 }
 if(old?.kind==='textHold'&&!old.moved&&!longPressFired){selectedText=old.index;selected=-1;render()}
 if(old?.kind==='dimLabelHold'&&!old.moved&&!longPressFired){selected=old.index;render()}
 pointer=null;

});
canvas.addEventListener('pointercancel',e=>{

 if(mode==='pan' && e.pointerType==='touch' && panTouchPoints.has(e.pointerId)){

   panTouchPoints.delete(e.pointerId);

   const remaining=Array.from(panTouchPoints.entries());

   if(remaining.length===1){

     const [id,p0]=remaining[0];

     pointer={
       kind:'pan',
       pointerId:id,
       x:p0.x,
       y:p0.y,
       ox:view.x,
       oy:view.y
     };

   }else{
     pointer=null;
   }

   return;
 }

 const wasFirst=pointer?.kind==='drawFirst';
 const wasShapeFirst=pointer?.kind==='shapeFirst';
 const wasShapeSecond=pointer?.kind==='shapeSecond';
 const wasTextFirst=pointer?.kind==='textFirst';
 const wasTextLeader=pointer?.kind==='textLeader';

 if(longPressTimer)clearTimeout(longPressTimer);

 longPressTimer=null;
 pointer=null;

 // 长度第一点取消
 if(wasFirst){
   livePoint=null;
   hideMagnifier();
   render();
   $('hint').textContent='第一点选择已取消，请重新按住滑动选择';
 }

 // 图形第一点取消；第二点取消时保留已确定的第一点，可重新选第二点。
 if(wasShapeFirst){
   firstPoint=null;livePoint=null;hideMagnifier();render();
   $('hint').textContent='图形第一点选择已取消，请重新选择';
 }
 if(wasShapeSecond){
   hideMagnifier();render();
   $('hint').textContent='图形第二点选择已取消，可以重新选择第二点';
 }
 // 文字第一点取消
 if(wasTextFirst){
   textStart=null;
   livePoint=null;
   hideMagnifier();
   render();
   $('hint').textContent='文字引线第一点选择已取消，请重新选择';
 }

 // 文字第二点取消，保留已经确定的第一点
 if(wasTextLeader){
   hideMagnifier();
   render();
   $('hint').textContent='文字位置选择已取消，可以重新按住滑动选择文字位置';
 }

});
$('stage').addEventListener('dblclick',e=>{
 if(!photo||mode!=='pan')return;
 e.preventDefault();
 // 触屏浏览器可能在双击手势后再派发 dblclick，避免重复放大。
 if(lastTouchZoomAt && performance.now()-lastTouchZoomAt<500)return;
 zoomPhotoAt(e.clientX,e.clientY);
});
$('stage').addEventListener('wheel',e=>{if(!photo)return;e.preventDefault();view.scale=Math.max(1,Math.min(4,view.scale*(e.deltaY<0?1.08:.92)));applyView()},{passive:false});
// 点击当前尺寸输入框，调用量房公用数字键盘
$('valueBar').addEventListener('click',()=>{

  if(!photo){
    return toast('请先拍照或选择照片');
  }

  if(selected<0 || !dims[selected]){
    return toast('请先点击照片上的尺寸标注');
  }

  // 打开当前选中尺寸的数字编辑器
  openDimValueEditor(selected);

});
$('applyValue').onclick=()=>{if(selected<0)return toast('请先选择一条尺寸线');snapshot();dims[selected].value=$('valueInput').value||'0';render()};

// 删除选中标注
const deletePicker=$('deletePicker');

$('deleteDim').onclick=()=>{
  deletePicker?.classList.add('hidden');

  closeNumericKeyboard();

  if(!photo)return toast('请先拍照或选择照片');

  // 取消尚未完成的尺寸
  if(pendingDim){
    pendingDim=null;
    firstPoint=null;
    pointer=null;
    mode='idle';
    hideMagnifier();
    render();
    toast('已取消当前未确认的尺寸');
    return;
  }

  // 尚未选中标注
  if(selected<0&&selectedText<0&&selectedShape<0){
    mode='idle';
    pointer=null;
    hideMagnifier();

    $('drawBtn').classList.remove('active');
    $('centerPanBtn').classList.remove('active');
    $('editPanel').classList.remove('show');

    $('hint').textContent='点击照片上的尺寸线、文字或图形选中，再点删除即可移除';

    render();
    toast('请先点击选中要删除的标注');
    return;
  }

  // 删除选中的标注
  snapshot();

  if(selectedText>=0){
    texts.splice(selectedText,1);
    selectedText=-1;
  }

  if(selected>=0){
    dims.splice(selected,1);
    selected=-1;
  }

  if(selectedShape>=0){
    shapes.splice(selectedShape,1);
    selectedShape=-1;
  }

  editingDimIndex=-1;
  pointer=null;
  hideMagnifier();

  $('hint').textContent='已删除选中标注';

  render();
  toast('已删除选中标注');
};

// 点击菜单以外的位置自动关闭
document.addEventListener('click',e=>{
  if(
    deletePicker &&
    !deletePicker.contains(e.target) &&
    e.target!==$('editBtn')
  ){
    deletePicker.classList.add('hidden');
  }
});

// 清空当前照片的全部标注
$('clearDims').onclick=()=>{
  deletePicker?.classList.add('hidden');

  if(!dims.length&&!texts.length&&!shapes.length){
    return toast('当前没有标注');
  }

  if(!confirm('确定清空当前照片的全部尺寸、文字和图形标注吗？')){
    return;
  }

  snapshot();
  dims=[];
  texts=[];
  shapes=[];
  selected=-1;
  selectedText=-1;
  selectedShape=-1;
  pendingDim=null;
  firstPoint=null;

  render();
  toast('已清空全部标注');
};

const photoUndo=$('photoUndo'),photoRedo=$('photoRedo');
if(photoUndo)photoUndo.onclick=e=>{e.preventDefault();e.stopPropagation();if(!history.length)return toast('没有可撤销的标注');redoStack.push(JSON.stringify({dims,texts,shapes}));restore(history.pop());};
if(photoRedo)photoRedo.onclick=e=>{e.preventDefault();e.stopPropagation();if(!redoStack.length)return toast('没有可恢复的标注');history.push(JSON.stringify({dims,texts,shapes}));restore(redoStack.pop());};
$('addText').onclick=()=>{
 if(!photo)return toast('请先拍照或从相册选择照片');

 closeNumericKeyboard();

 mode='text';
 selectedShape=-1;
 textStart=null;
 firstPoint=null;
 pointer=null;
 $('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');
 selectedText=-1;

 $('drawBtn').classList.remove('active');
 $('centerPanBtn').classList.remove('active');
 $('editBtn').classList.remove('active');
 $('editPanel').classList.remove('show');

 hideMagnifier();
 render();

 $('hint').textContent='文字标注：按住滑动选择引线第一点，松开确定；再按住滑动选择文字位置，松开后输入文字';

 toast('文字工具已启动：先选择引线第一点');
};
// 独立绘图按钮：自定义轻量弹层，不调用浏览器原生菜单。
const graphicBtn=$('graphicBtn'),graphicPicker=$('graphicPicker');
if(graphicBtn&&graphicPicker){
 graphicBtn.onclick=e=>{
   e.preventDefault();e.stopPropagation();
   if(!photo)return toast('请先拍照或从相册选择照片');
   $('sourcePicker')?.classList.add('hidden');
$('centerPanPicker')?.classList.add('hidden');
   graphicPicker.classList.toggle('hidden');
 };
 graphicPicker.querySelectorAll('[data-graphic]').forEach(btn=>{
   btn.onclick=e=>{
     e.preventDefault();e.stopPropagation();
     closeNumericKeyboard();
     const type=btn.dataset.graphic;
     mode='shape-'+type;selectedShape=-1;firstPoint=null;pointer=null;pendingDim=null;textStart=null;
     graphicPicker.classList.add('hidden');
     graphicBtn.classList.add('active');
     $('drawBtn').classList.remove('active');$('centerPanBtn').classList.remove('active');$('editBtn').classList.remove('active');
     $('editPanel').classList.remove('show');hideMagnifier();render();
     const name=type==='line'?'直线':type==='circle'?'圆形':type==='rect'?'矩形':'涂鸦';
     $('hint').textContent=type==='doodle'?'连续涂鸦：按住拖动画线，松开后可继续；1秒无操作自动结束，选中后可移动或拖动两端缩放':`${name}绘制：按住拖动选择第一点，松开确定；再按住拖动选择第二点，松开完成`;
     toast(`${name}绘制已启动：选择第一点`);
   };
 });
 document.addEventListener('pointerdown',e=>{
   if(!graphicPicker.contains(e.target)&&e.target!==graphicBtn&&!graphicBtn.contains(e.target))graphicPicker.classList.add('hidden');
 });
}

// 点击菜单以外的位置，自动关闭所有弹出菜单
document.addEventListener('pointerdown', e => {

  const menus = [
    'sourcePicker',
    'centerPanPicker',
    'graphicPicker'
  ];

  const buttons = [
    'sourceBtn',
    'centerPanBtn',
    'graphicBtn'
  ];

  menus.forEach(id => {
    const menu = $(id);
    if(!menu)return;

    const button = $(buttons[menus.indexOf(id)]);

    if(!menu.contains(e.target) && !button?.contains(e.target)){
      menu.classList.add('hidden');
    }
  });

});

$('btConnect').onclick=()=>{
 const api=sharedInput();
 if(!api||typeof api.connectBluetooth!=='function')return toast('量房蓝牙共享服务尚未就绪');
 api.connectBluetooth().catch(err=>toast('蓝牙连接失败：'+(err.message||err)));
};
const sharedApi=sharedInput();
if(sharedApi&&typeof sharedApi.subscribeBluetoothState==='function'){
 sharedApi.subscribeBluetoothState(connected=>{
  const button=$('btConnect');if(!button)return;
  button.classList.toggle('bt-connected',!!connected);
  button.setAttribute('aria-pressed',connected?'true':'false');
  button.title=connected?'蓝牙已连接':'连接蓝牙测距仪';
 });
}
window.addEventListener('resize',()=>{if(photo&&root.closest('#photoAnnotationOverlay')?.classList.contains('open'))resizeCanvas()});

function resetSession(){
 closeNumericKeyboard();
 if(activeCameraStream){activeCameraStream.getTracks().forEach(t=>t.stop());activeCameraStream=null;}
 $('cameraVideo').srcObject=null;
 photo=null;photoBaseData='';photoName='照片';dims=[];texts=[];shapes=[];history=[];redoStack=[];mode='idle';firstPoint=null;pendingDim=null;selected=-1;selectedText=-1;selectedShape=-1;editingDimIndex=-1;textStart=null;livePoint=null;pointer=null;currentPhotoIndex=-1;view={scale:1,x:0,y:0};
 $('canvas').classList.add('hidden');$('empty').classList.remove('hidden');$('gallery').classList.remove('show');$('cameraModal').classList.remove('show');$('editPanel').classList.remove('show');$('hint').textContent='先拍照或选择照片';$('valueInput').value='';$('valueBar').value='—';$('drawBtn').classList.remove('active');$('centerPanBtn').classList.remove('active');$('editBtn').classList.remove('active');$('graphicBtn')?.classList.remove('active');$('graphicPicker')?.classList.add('hidden');$('magnifier').style.display='none';
 color='#ed3029';fontScale=1.2;arrowStyle=window.LinuoBase?.getStorage('linuo_arrow_style','dot')||'dot';lineStyle=window.LinuoBase?.getStorage('linuo_line_style','dashed')||'dashed';labelStyle=localStorage.getItem('linuo_label_style')||'white';
 root.querySelectorAll('.swatch').forEach(b=>b.classList.toggle('active',b.dataset.color===color));
root.querySelectorAll('.fontbtn').forEach(b=>
 b.classList.toggle('active',Number(b.dataset.size)===fontScale)
);
 graphicLineStyle=localStorage.getItem('linuo_graphic_line_style')||'thick-dashed';
 $('arrowStyle').value=arrowStyle;$('lineStyle').value=lineStyle;$('labelStyle').value=labelStyle;if($('graphicLineStyle'))$('graphicLineStyle').value=graphicLineStyle;
 $('cameraInput').value='';if($('albumInput'))$('albumInput').value='';
}
function openPage(){resetSession();root.closest('#photoAnnotationOverlay').classList.add('open');root.closest('#photoAnnotationOverlay').setAttribute('aria-hidden','false');setTimeout(()=>{const overlay=root.closest('#photoAnnotationOverlay');if(overlay&&overlay.classList.contains('open')){if(photo)resizeCanvas();}},40);}
function closePage(){cacheCurrentPhotoToGallery();closeNumericKeyboard();if(activeCameraStream){activeCameraStream.getTracks().forEach(t=>t.stop());activeCameraStream=null;}$('cameraVideo').srcObject=null;$('cameraModal').classList.remove('show');root.closest('#photoAnnotationOverlay').classList.remove('open');root.closest('#photoAnnotationOverlay').setAttribute('aria-hidden','true');}
window.LinuoPhotoAnnotation={open:openPage,close:closePage};

/* 底部工具图标支持向上滑动激活，行为与量房工具栏一致 */
(function enablePhotoToolSwipe(){
 const nav=document.querySelector('#photoApp .bottom');if(!nav)return;
 let start=null,suppressClick=false,internalClick=false;
 nav.querySelectorAll('.tool').forEach(btn=>{
  btn.addEventListener('touchstart',e=>{const q=e.touches&&e.touches[0];if(q)start={x:q.clientX,y:q.clientY,btn};},{passive:true});
  btn.addEventListener('touchend',e=>{
   if(!start)return;const q=e.changedTouches&&e.changedTouches[0],s=start;start=null;
   if(q&&s.y-q.clientY>28&&Math.abs(q.clientX-s.x)<70){
    suppressClick=true;internalClick=true;btn.click();internalClick=false;setTimeout(()=>suppressClick=false,450);
   }
  },{passive:true});
  btn.addEventListener('click',e=>{if(suppressClick&&!internalClick){e.preventDefault();e.stopImmediatePropagation();suppressClick=false;}},true);
 });
})();

})();
