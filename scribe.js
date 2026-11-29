/* 立诺量房后台计算模块：几何计算、门洞几何和数据文件构建。 */
(function(global){
  'use strict';
  const BASE=global.LinuoBase;
  if(!BASE) throw new Error('公共基础模块 base.js 未加载');
  const CONFIG=BASE.CONFIG;
  const distance=BASE.distance; // 后台几何与前台统一使用同一距离算法
  function snap5(v){return BASE.snapToStep(v,CONFIG.UNIT.ROUND_STEP);} // 与前台使用同一取整函数 // 按统一步长取整
  function arcControlPoint(w){
    const mx=(w.a.x+w.b.x)/2,my=(w.a.y+w.b.y)/2;
    const dx=w.b.x-w.a.x,dy=w.b.y-w.a.y,L=Math.hypot(dx,dy)||1;
    const nx=-dy/L,ny=dx/L,bg=w.bulge||0;
    return {x:mx+nx*2*bg,y:my+ny*2*bg};
  }
  function pointOnWall(w,t){
    if(!w||!w.a||!w.b)return {x:0,y:0};
    if(!w.arc||!w.bulge)return {x:w.a.x+(w.b.x-w.a.x)*t,y:w.a.y+(w.b.y-w.a.y)*t};
    const c=arcControlPoint(w),u=1-t;
    return {x:u*u*w.a.x+2*u*t*c.x+t*t*w.b.x,y:u*u*w.a.y+2*u*t*c.y+t*t*w.b.y};
  }
  function wallCurveLength(w){
    if(!w||!w.a||!w.b)return 0;
    if(!w.arc||!w.bulge)return distance(w.a,w.b);
    let L=0,prev=w.a;
    for(let i=1;i<=CONFIG.GEOMETRY.ARC_SAMPLE_STEPS;i++){const q=pointOnWall(w,i/CONFIG.GEOMETRY.ARC_SAMPLE_STEPS);L+=distance(prev,q);prev=q;}
    return L;
  }
  function pointInPolygon(pt,poly){
    if(!pt||!Array.isArray(poly)||poly.length<3)return false;
    let inside=false;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++){
      const xi=poly[i].x,yi=poly[i].y,xj=poly[j].x,yj=poly[j].y;
      if(((yi>pt.y)!==(yj>pt.y))&&(pt.x<(xj-xi)*(pt.y-yi)/(yj-yi)+xi))inside=!inside;
    }
    return inside;
  }
  function pointOnPolygonBoundary(pt,poly,tol=3){
    if(!pt||!Array.isArray(poly)||poly.length<2)return false;
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y,ll=dx*dx+dy*dy||1;
      const u=Math.max(0,Math.min(1,((pt.x-a.x)*dx+(pt.y-a.y)*dy)/ll));
      if(Math.hypot(pt.x-(a.x+u*dx),pt.y-(a.y+u*dy))<=tol)return true;
    }
    return false;
  }
  function segmentIntersection(a1,a2,b1,b2){
    const d1x=a2.x-a1.x,d1y=a2.y-a1.y,d2x=b2.x-b1.x,d2y=b2.y-b1.y;
    const den=d1x*d2y-d1y*d2x;if(Math.abs(den)<1e-9)return null;
    const t=((b1.x-a1.x)*d2y-(b1.y-a1.y)*d2x)/den;
    const u=((b1.x-a1.x)*d1y-(b1.y-a1.y)*d1x)/den;
    const eps=1e-8;if(t>=-eps&&t<=1+eps&&u>=-eps&&u<=1+eps){const tc=Math.max(0,Math.min(1,t));return {x:a1.x+d1x*tc,y:a1.y+d1y*tc};}
    return null;
  }
  function distanceToSegment(p,a,b){
    const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
    let u=l?((p.x-a.x)*dx+(p.y-a.y)*dy)/l:0;u=Math.max(0,Math.min(1,u));
    return Math.hypot(p.x-(a.x+u*dx),p.y-(a.y+u*dy));
  }
  function openingJambs(w,it,defaultThick,getBlankSide){
    if(!w||!w.a||!w.b){return Array.isArray(it&&it.jambs)?it.jambs:[];}
    const L=Number(w.len)||distance(w.a,w.b)||1;
    const width=Math.max(0,Number(it&&it.width)||0),h=width/(2*L);
    const t=Number(it&&it.t)||0,ts=[Math.max(0,Math.min(1,t-h)),Math.max(0,Math.min(1,t+h))];
    const e=.002,th=Math.max(1,Number(it&&it.frameThick)||Number(w.thick)||Number(defaultThick)||CONFIG.WALL.DEFAULT_THICKNESS);
    return ts.map(tt=>{
      const q=pointOnWall(w,tt),a=pointOnWall(w,Math.max(0,tt-e)),b=pointOnWall(w,Math.min(1,tt+e));
      let dx=b.x-a.x,dy=b.y-a.y,ll=Math.hypot(dx,dy)||1;dx/=ll;dy/=ll;
      const nx=-dy,ny=dx,side=(Number(it&&it.side)||(typeof getBlankSide==='function'?getBlankSide(w,tt):1));
      return {a:{x:q.x,y:q.y},b:{x:q.x+nx*th*side,y:q.y+ny*th*side}};
    });
  }
  function escapeDXF(value){
    if(value===null||value===undefined)return '';
    return String(value).replace(/[^\x00-\x7F]/g,ch=>'\\U+'+ch.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
  }
  function safeExportName(value){return String(value||'立诺量房项目').replace(/[\\/:*?"<>|\s]+/g,'_').replace(/^_+|_+$/g,'')||'立诺量房项目';}
  function serializeJSON(state,meta){
    if(!state||typeof state!=='object')throw new Error('项目状态无效');
    const payload=Object.assign({},state,{__meta:Object.assign({app:'立诺量房',version:'V0.44+',schema:3,exportedAt:new Date().toISOString()},meta||{})});
    return JSON.stringify(payload,null,2);
  }
/* DXF实体构建：仅负责根据项目状态计算实体，不操作页面或浏览器下载。 */
  function buildDXF(state, helpers){
    const S = state || {};
    const h = helpers || {};
    const types = h.types || {};
    const pointTypes = h.pointTypes || {};
    const posOnWall = h.posOnWall;
    const getPointPos = h.getPointPos;
    const getOpeningJambs = h.getOpeningJambs;
    const dxfLabel = h.dxfLabel;
    const getBlankSide = h.getBlankSide;
    const entryDoorGeometry = h.entryDoorGeometry;
    const entryDoorEndpointConnected = h.entryDoorEndpointConnected;
    const entryDoorEndpointIsClosedRegion = h.entryDoorEndpointIsClosedRegion || entryDoorEndpointConnected;
    const dist = api.distance;
  const esc=escapeDXF;
  const out=[
    '0','SECTION','2','HEADER','9','$INSUNITS','70','4','0','ENDSEC',
    // 定义图层及图层颜色
    '0','SECTION','2','TABLES',
      '0','TABLE','2','LAYER','70','4',
        '0','LAYER','2',esc('墙体'),'70','0','62','7','6','CONTINUOUS',
        '0','LAYER','2',esc('门窗'),'70','0','62','1','6','CONTINUOUS',
        '0','LAYER','2',esc('文本'),'70','0','62','3','6','CONTINUOUS',
        '0','LAYER','2',esc('符号'),'70','0','62','2','6','CONTINUOUS',
      '0','ENDTAB',
    '0','ENDSEC',
    '0','SECTION','2','ENTITIES'
  ];
  
  // 移除 color 参数，使所有实体颜色默认随层
  const line=(a,b,layer='墙体') => {
    out.push('0','LINE','8',esc(layer),
             '10',String(a.x),'20',String(a.y),'30','0',
             '11',String(b.x),'21',String(b.y),'31','0');
  };
  const dashedLine=(a,b,layer='门窗')=>{
    const len=dist(a,b);if(len<1)return;const ux=(b.x-a.x)/len,uy=(b.y-a.y)/len;
    const dash=CONFIG.GEOMETRY.DXF_DASH,gap=CONFIG.GEOMETRY.DXF_GAP;let at=0;
    while(at<len){const end=Math.min(len,at+dash);line({x:a.x+ux*at,y:a.y+uy*at},{x:a.x+ux*end,y:a.y+uy*end},layer);at=end+gap;}
  };
  const circle=(c,r,layer='符号')=>out.push('0','CIRCLE','8',esc(layer),'10',String(c.x),'20',String(c.y),'30','0','40',String(r));
  const arcPolyline=(center,r,a1,a2,layer='门窗',steps=16)=>{
    // 与画布门扇开启弧采用相同的圆心、半径和方向
    let delta=a2-a1;while(delta<0)delta+=Math.PI*2;while(delta>Math.PI*2)delta-=Math.PI*2;
    let prev={x:center.x+r*Math.cos(a1),y:center.y+r*Math.sin(a1)};
    for(let i=1;i<=steps;i++){const a=a1+delta*i/steps;const q={x:center.x+r*Math.cos(a),y:center.y+r*Math.sin(a)};line(prev,q,layer);prev=q;}
  };
  S.walls.forEach((w,wi)=>{
    const L=Math.max(1,Number(w.len)||dist(w.a,w.b));
    const gaps=(S.items||[]).filter(it=>it.wall===wi&&['opening','window','bay','special'].includes(it.type))
      .map(it=>[Math.max(0,(Number(it.t)||0)-(Number(it.width)||0)/(2*L)),Math.min(1,(Number(it.t)||0)+(Number(it.width)||0)/(2*L))])
      .sort((a,b)=>a[0]-b[0]);
    const ranges=[];let at=0;
    gaps.forEach(([a,b])=>{if(a>at)ranges.push([at,a]);at=Math.max(at,b);});
    if(at<1)ranges.push([at,1]);
    ranges.forEach(([t0,t1])=>{
      if(t1-t0<1e-6)return;
      if(w.arc&&w.bulge){
        const steps=Math.max(4,Math.ceil(32*(t1-t0)));
        let prev=posOnWall(w,t0);
        for(let k=1;k<=steps;k++){
          const q=posOnWall(w,t0+(t1-t0)*k/steps);
          line(prev,q,'墙体');prev=q;
        }
      }else{
        line(posOnWall(w,t0),posOnWall(w,t1),'墙体');
      }
    });
  });
  // 自动生成的入户门矩形与两个 50mm 起点标识一并写入 DXF。
  if(S.entryDoor&&S.entryDoor.a&&S.entryDoor.b){
    const d=S.entryDoor,geo=entryDoorGeometry(),a=d.a,b=d.b,c=geo.c,e=geo.e;
    const L=Math.hypot(b.x-a.x,b.y-a.y)||Number(d.width)||CONFIG.DOOR.DEFAULT_WIDTH;
    const th=Math.max(1,Number(d.thick)||Number(S.defaultWallThick)||CONFIG.WALL.DEFAULT_THICKNESS);
    // 洞口分界线采用虚线；门框其余三边仍为实体线。
    dashedLine(a,b,'门窗');line(b,c,'门窗');line(c,e,'门窗');line(e,a,'门窗');
    if(!entryDoorEndpointConnected(a)&&!entryDoorEndpointIsClosedRegion(a))circle(a,25,'符号');if(!entryDoorEndpointConnected(b)&&!entryDoorEndpointIsClosedRegion(b))circle(b,25,'符号');
    out.push('0','TEXT','8',esc('文本'),'10',String((a.x+b.x)/2),'20',String((a.y+b.y)/2+th/2),'30','0','40','100','1',esc('TD'+String(Math.round(d.width||L)).padStart(4,'0')+'H'+(d.height||CONFIG.DOOR.DEFAULT_HEIGHT)));
  }
  S.items.forEach(it=>{
    if(types[it.type]&&S.walls[it.wall]){
      const w=S.walls[it.wall];
      const L=w.len||1;
      const t=Math.max(0.0001,Math.min(0.9999,it.t));
      const e=0.004/L;
      const c1=posOnWall(w,Math.max(0,t-e));
      const c2=posOnWall(w,Math.min(1,t+e));
      let ux=c2.x-c1.x,uy=c2.y-c1.y;
      const ul=Math.hypot(ux,uy)||1;ux/=ul;uy/=ul;
      // 画布屏幕坐标的法线转换到DXF世界坐标（Y轴向上）
      const nx=uy,ny=-ux;
      const c=posOnWall(w,t);
      const h=it.width/2;
      const A={x:c.x-ux*h,y:c.y-uy*h};
      const B={x:c.x+ux*h,y:c.y+uy*h};
      const side=it.side||1;
      /* 文字方向沿墙：切线角限制在 ±90°，位置沿法线偏移 */
      const wallAng=Math.atan2(uy,ux);
      let textAng=wallAng*180/Math.PI;
      if(textAng>90) textAng-=180;
      if(textAng<-90) textAng+=180;
      let tx=nx, ty=ny;
      if(ty<0||(ty===0&&tx<0)){tx=-tx;ty=-ty;}
      const textX=c.x+tx*70;
      const textY=c.y+ty*70;
      // DXF 中以简洁轮廓区分门、垭口、推拉门、窗及电箱
      const blankSide=Number(it.side)||getBlankSide(w,t);
      const frame=Math.max(1,Number(it.frameThick)||Number(w.thick)||Number(S.defaultWallThick)||CONFIG.WALL.DEFAULT_THICKNESS);
      const O1={x:A.x+nx*frame*blankSide,y:A.y+ny*frame*blankSide},O2={x:B.x+nx*frame*blankSide,y:B.y+ny*frame*blankSide};
      if(it.type==='door'){
        line(O1,O2,'门窗');line(A,O1,'门窗');
        line(A,{x:A.x+ux*h,y:A.y-uy*h},'门窗');
        const a1=Math.atan2(uy,ux),a2=Math.atan2(ny*side,nx*side);
        // 按画布的屏幕角度递增绘制，转换为DXF世界坐标时反转Y轴
        let delta=a2-a1;while(delta<0)delta+=Math.PI*2;while(delta>Math.PI*2)delta-=Math.PI*2;
        let prev={x:A.x+h*Math.cos(a1),y:A.y-h*Math.sin(a1)};
        for(let k=1;k<=16;k++){const ang=a1+delta*k/16;const q={x:A.x+h*Math.cos(ang),y:A.y-h*Math.sin(ang)};line(prev,q,'门窗');prev=q;}
      }else if(it.type==='opening'){
        // 门洞图例以矩形表示，不创建门厚长度短墙线。
        const jambs=getOpeningJambs(it);
        if(jambs.length===2){
          // 门洞左右两个墙面端点自动连线，外侧两个端点也自动连线，闭合为矩形图例。
          line(jambs[0].a,jambs[1].a,'门窗');
          line(jambs[1].a,jambs[1].b,'门窗');
          line(jambs[1].b,jambs[0].b,'门窗');
          line(jambs[0].b,jambs[0].a,'门窗');
          const jambInset=Math.min(24,h*.28);
          if(jambInset>1){
            const T0={x:ux*jambInset,y:uy*jambInset},T1={x:-ux*jambInset,y:-uy*jambInset};
            line({x:jambs[0].a.x+T0.x,y:jambs[0].a.y+T0.y},{x:jambs[0].b.x+T0.x,y:jambs[0].b.y+T0.y},'门窗');
            line({x:jambs[1].a.x+T1.x,y:jambs[1].a.y+T1.y},{x:jambs[1].b.x+T1.x,y:jambs[1].b.y+T1.y},'门窗');
          }
        }
      }else if(it.type==='window'||it.type==='special'){
        // Canvas中窗体沿屏幕法线向外侧偏移；DXF的世界Y轴向上，法线符号需反转后保持同向。
        const winSide=-blankSide,d1=frame*.5*winSide,d2=frame*winSide;
        const C1={x:A.x+nx*d2,y:A.y+ny*d2},C2={x:B.x+nx*d2,y:B.y+ny*d2};
        line(A,B,'门窗');line(B,C2,'门窗');line(C2,C1,'门窗');line(C1,A,'门窗');
        line({x:A.x+nx*d1,y:A.y+ny*d1},{x:B.x+nx*d1,y:B.y+ny*d1},'门窗');
      }else if(it.type==='bay'){
        // 飘窗DXF仅输出矩形外框，与画布图案一致。
        const baySide=-blankSide,
              d=(Number(it.depth)||0)*baySide,
              C1={x:A.x+nx*d,y:A.y+ny*d},
              C2={x:B.x+nx*d,y:B.y+ny*d};
        line(A,B,'门窗');line(A,C1,'门窗');line(B,C2,'门窗');line(C1,C2,'门窗');
      }else if(it.type==='powerBox'||it.type==='weakBox'){
        const d=(it.frameThick||30)*side,C1={x:A.x+nx*d,y:A.y+ny*d},C2={x:B.x+nx*d,y:B.y+ny*d};
        line(A,B,'符号');line(B,C2,'符号');line(C2,C1,'符号');line(C1,A,'符号');
        if(it.type==='powerBox'){line(A,C2,'符号');line(B,C1,'符号');}
        else out.push('0','CIRCLE','8',esc('符号'),'10',String((A.x+B.x+C1.x+C2.x)/4),'20',String((A.y+B.y+C1.y+C2.y)/4),'30','0','40',String(Math.max(12,it.width*.12)));
      }
      out.push('0','TEXT','8',esc('文本'),
        '10',String(textX),'20',String(textY),'30','0',
        '40','120','50',String(textAng),
        '72','1','73','1','11',String(textX),'21',String(textY),'31','0',
        '1',esc(dxfLabel(it)));
    }else if(pointTypes[it.type]&&it.p){
      const pos=getPointPos(it);
      if(!pos)return;
      // 柱放入墙体图层，其他点状构件放入符号图层
      let pLayer = '符号';
      let pColor = 2; // 黄色
       if (it.type === 'column') {
        pLayer = '墙体';
      }
      
      if(pos.kind==='rect'){
        const {x0,y0,L,W}=pos;
        line({x:x0,y:y0},{x:x0+L,y:y0}, pLayer);
        line({x:x0+L,y:y0},{x:x0+L,y:y0+W}, pLayer);
        line({x:x0+L,y:y0+W},{x:x0,y:y0+W}, pLayer);
        line({x:x0,y:y0+W},{x:x0,y:y0}, pLayer);
      }else{
        out.push('0','CIRCLE','8',esc(pLayer),
          '10',String(pos.cx),'20',String(pos.cy),'30','0',
          '40',String(pos.r));
      }
      
      // 点状构件采用与画布一致的特征图形
      if(pos.kind==='rect'){
        const {x0,y0,L,W}=pos;
        if(it.type==='chimney'){
          line({x:x0,y:y0},{x:x0+L,y:y0+W},pLayer);
          line({x:x0+L,y:y0},{x:x0,y:y0+W},pLayer);
          const ix=x0+L*.18,iy=y0+W*.18,iw=L*.64,ih=W*.64;
          line({x:ix,y:iy},{x:ix+iw,y:iy},pLayer);line({x:ix+iw,y:iy},{x:ix+iw,y:iy+ih},pLayer);
          line({x:ix+iw,y:iy+ih},{x:ix,y:iy+ih},pLayer);line({x:ix,y:iy+ih},{x:ix,y:iy},pLayer);
        }
      }else if(it.type==='sewer'){
        circle({x:pos.cx,y:pos.cy},pos.r*.68,pLayer);
        circle({x:pos.cx,y:pos.cy},pos.r*.2,pLayer);
      }else if(it.type==='drain'){
        // 椭圆轮廓与画布一致（DXF以短线段近似椭圆）
        let prev={x:pos.cx+pos.r*.48,y:pos.cy};
        for(let k=1;k<=24;k++){const a=Math.PI*2*k/24;const q={x:pos.cx+pos.r*.48*Math.cos(a),y:pos.cy-pos.r*.68*Math.sin(a)};line(prev,q,pLayer);prev=q;}
        line({x:pos.cx-pos.r*.3,y:pos.cy-pos.r*.78},{x:pos.cx+pos.r*.3,y:pos.cy-pos.r*.78},pLayer);
      }else if(it.type==='floorDrain'){
        const d=pos.r*.58;
        line({x:pos.cx-d,y:pos.cy-d},{x:pos.cx+d,y:pos.cy+d},pLayer);
        line({x:pos.cx+d,y:pos.cy-d},{x:pos.cx-d,y:pos.cy+d},pLayer);
        line({x:pos.cx,y:pos.cy-pos.r*.78},{x:pos.cx,y:pos.cy+pos.r*.78},pLayer);
        line({x:pos.cx-pos.r*.78,y:pos.cy},{x:pos.cx+pos.r*.78,y:pos.cy},pLayer);
      }

      // 点状构件文字标注放入文本图层
      out.push('0','TEXT','8',esc('文本'),'10',String(pos.cx+70),'20',String(pos.cy+70),'30','0','40','120',
        '72','1','73','1','11',String(pos.cx+70),'21',String(pos.cy+70),'31','0',
        '1',esc(it.label||pointTypes[it.type]));
    }
  });
   S.texts.forEach(t=>{
    const deg = (t.angle||0) * 180 / Math.PI;
    out.push('0','TEXT','8',esc('文本'),'10',String(t.p.x),'20',String(t.p.y),'30','0','40','120',
      '50',String(deg),
      '72','1','73','1','11',String(t.p.x),'21',String(t.p.y),'31','0',
      '1',esc(t.text));
  });
  

  // 添加当前层高文本到图纸右上角
  let tX = 20, tY = 20;
  if(S.walls.length){
    const xs=[], ys=[];
    S.walls.forEach(w=>{xs.push(w.a.x,w.b.x);ys.push(w.a.y,w.b.y)});
    tX = Math.max(...xs) + 20;
    tY = Math.max(...ys) + 20; // DXF的Y轴向上为正，向右和向上各偏移20
  }
  out.push('0','TEXT','8',esc('文本'),'10',String(tX),'20',String(tY),'30','0','40','120','50','0',
    '72','1','73','1','11',String(tX),'21',String(tY),'31','0',
    '1',esc('层高'+S.height));
  
  out.push('0','ENDSEC','0','EOF');

    return out.join('\r\n');
  }

  const api={snap5,distance,arcControlPoint,pointOnWall,wallCurveLength,pointInPolygon,pointOnPolygonBoundary,segmentIntersection,distanceToSegment,openingJambs,escapeDXF,safeExportName,serializeJSON,buildDXF};
  global.LinuoScribe=Object.freeze(api);
})(window);


/* ===== 门窗构件模块 ===== */
(function(global){
  'use strict';
  const BASE = global.LinuoBase;
  if(!BASE) throw new Error('公共基础模块 base.js 未加载');
  const CONFIG = BASE.CONFIG;

  function create(env){
    const getState=()=>env.getState();
    const getCtx=()=>env.getCanvasContext();
    const dist=env.distance;

    function getOpeningJambs(it){
      const S=getState();
      const w=S.walls&&S.walls[it&&it.wall];
      return env.ScribeEngine.openingJambs(w,it,S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS,env.getBlankSide);
    }

    // 门洞外侧两端之间的连接线作为虚拟几何边保存，不插入实体墙数组，避免改变原墙线和墙长统计。
    function getOpeningBridgeLine(it){
      const jambs=getOpeningJambs(it);
      if(!Array.isArray(jambs)||jambs.length!==2)return null;
      // 连接两侧门框外端点，形成门洞外沿的闭合线。
      return {a:{x:jambs[0].b.x,y:jambs[0].b.y},b:{x:jambs[1].b.x,y:jambs[1].b.y}};
    }
    function getOpeningEndpointLine(it){
      const jambs=getOpeningJambs(it);
      if(!Array.isArray(jambs)||jambs.length!==2)return null;
      // 同时记录墙面一侧的两个洞口端点连线；不加入实体墙数组，避免重复计量。
      return {a:{x:jambs[0].a.x,y:jambs[0].a.y},b:{x:jambs[1].a.x,y:jambs[1].a.y}};
    }
    function syncOpeningBridgeLine(it){
      if(!it||it.type!=='opening')return null;
      const jambs=getOpeningJambs(it);
      if(!Array.isArray(jambs)||jambs.length!==2)return null;
      it.jambs=jambs.map(s=>({a:{...s.a},b:{...s.b}}));
      it.endpointLine={a:{...jambs[0].a},b:{...jambs[1].a}};
      it.linkLine={a:{...jambs[0].b},b:{...jambs[1].b}};
      return it.linkLine;
    }

    function getEntryDoorPoints(){
      const d=getState().entryDoor;
      if(!d||!d.a||!d.b)return [];
      return [{x:d.a.x,y:d.a.y},{x:d.b.x,y:d.b.y}];
    }

    
function getEntryInsideSide(){
  const S=getState(),d=S.entryDoor;
  if(!d||!d.a||!d.b)return 1;

  // 已经确定过入户门方向，永久保持，不再重新计算。
  if(d.insideSideLocked===true){
    return Number(d.insideSide)===-1?-1:1;
  }

  const dx=d.b.x-d.a.x;
  const dy=d.b.y-d.a.y;
  const baseLen=Math.hypot(dx,dy)||1;

  let plus=0,minus=0;

  // 分别记录门的两个端点是否已经连接墙线。
  const connectedEnds={a:false,b:false};

  (S.walls||[]).forEach(w=>{
    if(!w||!w.a||!w.b||w.openingJamb)return;

    [[w.a,w.b],[w.b,w.a]].forEach(([end,other])=>{

      const da=dist(end,d.a);
      const db=dist(end,d.b);

      if(da<=5)connectedEnds.a=true;
      else if(db<=5)connectedEnds.b=true;
      else return;

      const vx=other.x-end.x;
      const vy=other.y-end.y;
      const ll=Math.hypot(vx,vy)||1;

      const cross=(dx*vy-dy*vx)/(baseLen*ll);

      if(Math.abs(cross)<0.18)return;

      const weight=Math.min(ll,1200);

      if(cross>0)plus+=weight;
      else minus+=weight;
    });
  });

  // 只有一个端点连接时，才允许首次确定入户门方向。
  // 两个端点同时连接后，禁止根据新的墙线重新翻转。
  const onlyOneConnected=
    connectedEnds.a!==connectedEnds.b;

  if(onlyOneConnected){

    if(plus>minus*1.15&&plus>0){
      d.insideSide=1;
      d.insideSideLocked=true;
      env.persist();

    }else if(minus>plus*1.15&&minus>0){
      d.insideSide=-1;
      d.insideSideLocked=true;
      env.persist();
    }
  }

  return Number(d.insideSide)===-1?-1:1;
}


    function entryDoorGeometry(){
      const S=getState(),d=S.entryDoor;
      if(!d||!d.a||!d.b)return null;
      const dx=d.b.x-d.a.x,dy=d.b.y-d.a.y,L=Math.hypot(dx,dy)||1;
      const nx=-dy/L,ny=dx/L,th=Math.max(1,Number(d.thick)||Number(S.defaultWallThick)||CONFIG.WALL.DEFAULT_THICKNESS);
      const side=getEntryInsideSide();
      return {a:{...d.a},b:{...d.b},c:{x:d.b.x+nx*th*side,y:d.b.y+ny*th*side},e:{x:d.a.x+nx*th*side,y:d.a.y+ny*th*side},side};
    }

    function hitEntryDoor(p){
      const g=entryDoorGeometry();if(!g)return false;
      const poly=[env.screen(g.a),env.screen(g.b),env.screen(g.c),env.screen(g.e)];
      let inside=false;
      for(let i=0,j=poly.length-1;i<poly.length;j=i++){
        const a=poly[i],b=poly[j];
        const cross=((a.y>p.y)!==(b.y>p.y))&&(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y||1e-9)+a.x);
        if(cross)inside=!inside;
      }
      if(!inside)return false;
      const endRadius=Math.max(12,25*env.getScale()+6);
      return dist(p,env.screen(g.a))>endRadius&&dist(p,env.screen(g.b))>endRadius;
    }

    function drawEntryDoor(){
      const S=getState(),d=S.entryDoor,g=entryDoorGeometry();if(!d||!g)return;
      const c=getCtx(),a=env.screen(g.a),b=env.screen(g.b),p2=env.screen(g.c),p3=env.screen(g.e);
      c.save();
      c.fillStyle='rgba(40,120,223,.10)';c.strokeStyle='#2878df';c.lineWidth=1.8;
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.lineTo(p2.x,p2.y);c.lineTo(p3.x,p3.y);c.closePath();c.fill();c.stroke();
      c.strokeStyle='#2878df';c.lineWidth=2;c.setLineDash([6,4]);
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();c.setLineDash([]);
      c.fillStyle='#1677e8';c.font='7.7px sans-serif';c.textAlign='center';
      c.fillText(Math.round(Number(d.width)||Math.hypot(d.b.x-d.a.x,d.b.y-d.a.y))+'×'+Math.round(Number(d.height)||2100),(a.x+b.x+p2.x+p3.x)/4,(a.y+b.y+p2.y+p3.y)/4);
      const r=Math.max(1,25*env.getScale());
      [{s:a,w:g.a},{s:b,w:g.b}].forEach(item=>{
        // 端点一旦与任意墙线连接，立即取消红色端点标识。
        if(env.entryDoorEndpointConnected && env.entryDoorEndpointConnected(item.w))return;
        if(env.entryDoorEndpointIsClosedRegion && env.entryDoorEndpointIsClosedRegion(item.w))return;
        c.beginPath();c.arc(item.s.x,item.s.y,r,0,Math.PI*2);c.fillStyle='rgba(255,255,255,.98)';c.fill();c.strokeStyle='#e53935';c.lineWidth=2;c.stroke();
        c.beginPath();c.arc(item.s.x,item.s.y,4.4,0,Math.PI*2);c.fillStyle='#e53935';c.fill();
      });
      c.restore();
    }

    function drawOpening(it,w,P,scrLen){
      const S=getState(),c=getCtx(),scale=env.getScale();
      const L=w.len||1,t=it.t,e=.004;
      const p1=env.pointOnPath(P,Math.max(0,t-e)),p2=env.pointOnPath(P,Math.min(1,t+e));
      let ux=p2.x-p1.x,uy=p2.y-p1.y;const ul=Math.hypot(ux,uy)||1;ux/=ul;uy/=ul;
      const nx=-uy,ny=ux,center=env.pointOnPath(P,t),halfPx=Math.max(1,(Number(it.width)||0)/(2*L)*scrLen);
      const A={x:center.x-ux*halfPx,y:center.y-uy*halfPx};
      const B={x:center.x+ux*halfPx,y:center.y+uy*halfPx};
      const side=Number(it.side)||env.getBlankSide(w,t)||1;
      // 屏幕法线与世界坐标Y轴方向相反；负号使图例方向与DXF世界坐标一致。
      const sign=-side;
      const thick=Math.max(1,Number(it.frameThick)||Number(w.thick)||Number(S.defaultWallThick)||CONFIG.WALL.DEFAULT_THICKNESS);
      const line=(a,b)=>{c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();};
      const offset=(p,d)=>({x:p.x+nx*d,y:p.y+ny*d});
      const poly=(points)=>{c.beginPath();c.moveTo(points[0].x,points[0].y);for(let i=1;i<points.length;i++)c.lineTo(points[i].x,points[i].y);c.closePath();c.stroke();};
      let symbolDepth=thick*scale;
      c.save();c.strokeStyle='#2878df';c.lineWidth=1.7;c.lineCap='round';c.lineJoin='round';
      if(it.type==='powerBox'||it.type==='weakBox'){
        const d=Math.max(2,Math.min(4,(it.frameThick||30)*scale))*side;
        const C1={x:A.x+nx*d,y:A.y+ny*d},C2={x:B.x+nx*d,y:B.y+ny*d};
        poly([A,B,C2,C1]);
        // 弱电箱直接复用强电箱的完整预览比例和内部交叉线，避免图形过小。
        line(A,C2);line(B,C1);
      }else if(it.type==='opening'){
        const C=offset(A,symbolDepth*sign),D=offset(B,symbolDepth*sign);
        // 门洞：按墙厚绘制闭合矩形，并在两端加入门框短线。
        poly([A,B,D,C]);
        const inset=Math.min(24*scale,halfPx*.28);
        if(inset>1.2){
          line({x:A.x+ux*inset,y:A.y+uy*inset},{x:C.x+ux*inset,y:C.y+uy*inset});
          line({x:B.x-ux*inset,y:B.y-uy*inset},{x:D.x-ux*inset,y:D.y-uy*inset});
        }
        symbolDepth=thick*scale;
      }else if(it.type==='window'||it.type==='special'){
        const C=offset(A,symbolDepth*sign),D=offset(B,symbolDepth*sign);
        // 窗及特殊标识：矩形框内增加一道横向分格线。
        poly([A,B,D,C]);
        if(it.type==='special'){
          line(A,D);
        }else{
          line(offset(A,symbolDepth*sign*.5),offset(B,symbolDepth*sign*.5));
        }
            }else if(it.type==='bay'){
        const depth=Math.max(1,Number(it.depth)||CONFIG.ITEM.BAY_DEPTH)*scale;
        const C=offset(A,depth*sign),D=offset(B,depth*sign);
        // 飘窗仅保留矩形外框。
        poly([A,B,D,C]);
        symbolDepth=depth;
      }
      c.restore();

      // 宽度尺寸线：黄色尺寸线、端部斜刻度；构件名称保持绿色，便于与墙线区分。
      if(['opening','window','bay'].includes(it.type)){
        const dimGap=2,dimOffset=(symbolDepth+dimGap)*sign; // 与墙体尺寸文字保持相同的2px间距
        const DA=offset(A,dimOffset),DB=offset(B,dimOffset),EA=offset(A,symbolDepth*sign),EB=offset(B,symbolDepth*sign);
        c.save();c.strokeStyle='#d6b900';c.fillStyle='#26364b';c.lineWidth=1;c.font='7.7px sans-serif';c.textAlign='center';c.textBaseline='middle';
        let ang=Math.atan2(uy,ux);if(ang>Math.PI/2||ang<-Math.PI/2)ang+=Math.PI;
        c.save();c.translate((DA.x+DB.x)/2,(DA.y+DB.y)/2);c.rotate(ang);c.fillText(String(Math.round(Number(it.width)||0)),0,0);c.restore();
        if(it.type==='opening'){
          // 墙厚文字放在门洞矩形的几何中心，避免偏离门洞。
          const TP=offset({x:(A.x+B.x)/2,y:(A.y+B.y)/2},symbolDepth*sign*.5);
          let wallAng=Math.atan2(uy,ux);if(wallAng>Math.PI/2||wallAng<-Math.PI/2)wallAng+=Math.PI;
          c.save();c.translate(TP.x,TP.y);c.rotate(wallAng);c.fillStyle='#64748b';c.font='7.7px sans-serif';c.textAlign='center';c.textBaseline='middle';
          c.fillText(String(Math.round(thick))+'(厚)',0,0);c.restore();
        }
        if(it.type==='bay'){
          const sideP=offset({x:B.x,y:B.y},symbolDepth*sign*.5);
          c.save();c.translate(sideP.x+nx*10,sideP.y+ny*10);c.rotate(Math.atan2(ny,nx));c.fillStyle='#64748b';c.font='7px sans-serif';c.fillText(String(Math.round(Number(it.depth)||0)),0,0);c.restore();
        }
        c.restore();
      }else{
        // 构件名称不在画布显示，仅保留构件轮廓和尺寸数字。

      }

      // 门洞每个外端点独立管理：只要该端点作为起点成功画出墙线，立即隐藏自己的红圈。
      if(it.type==='opening'){
        const jambs=getOpeningJambs(it);
        const ends=jambs.length===2?[jambs[0].b,jambs[1].b]:[];
        const active=ends.filter(q=>!(env.openingEndpointStartUsed&&env.openingEndpointStartUsed(q))&&!(env.openingEndpointConnected&&env.openingEndpointConnected(it,q)));
        c.save();c.strokeStyle='#e53935';c.fillStyle='rgba(255,255,255,.96)';c.lineWidth=1.6;
        const rr=Math.max(1,25*scale);active.forEach(q=>{const z=env.screen(q);c.beginPath();c.arc(z.x,z.y,rr,0,Math.PI*2);c.fill();c.stroke();});c.restore();
      }
    }

    async function itemEditor(hit,type){
      const S=getState(),$=env.$,w=S.walls[hit.i];
      if(w)env.zoomToWorldPoint(env.posOnWall(w,hit.t));
      const isOpening=type==='opening'||type==='door'||type==='sliding';
      if(isOpening)type='opening';
      const isBox=type==='powerBox'||type==='weakBox',isWin=type==='window'||type==='bay'||type==='special',isBay=type==='bay';
      const defaults={
        opening:{width:CONFIG.DOOR.DEFAULT_WIDTH,height:CONFIG.DOOR.DEFAULT_HEIGHT,thick:S.defaultWallThick||w?.thick||CONFIG.WALL.DEFAULT_THICKNESS},
        window:{width:1500,height:2000,sill:700,thick:w?.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS},special:{width:1500,height:2000,sill:0,thick:w?.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS,name:'特殊标识'},
        bay:{width:1800,height:2000,sill:700,depth:CONFIG.ITEM.BAY_DEPTH},
        powerBox:{width:400,height:600,sill:1600,thick:30},weakBox:{width:300,height:400,sill:300,thick:30}
      };
      const last=(S.lastInputs&&S.lastInputs[type])||{},def=Object.assign({},defaults[type]||{},last);
      if(type==='special'){const entered=await window.LinuoDialog.input('特殊标识名称','请输入标识名称',def.name||'特殊标识');if(entered===null)return;def.name=String(entered).trim()||'特殊标识';if(env.setMandatorySetupLock)env.setMandatorySetupLock(true);}
      const defEdgeSide=last.edgeSide==='right'?'right':'left',edge=Math.round(Math.min(hit.t,1-hit.t)*w.len);
      const panelContent=document.getElementById('componentCreatePanelTemplate').content.cloneNode(true);
      panelContent.querySelector('#iw').value=def.width;
      panelContent.querySelector('#iheight').value=Number(def.height)||2100;
      panelContent.querySelector('#iedge').value=edge;
      const optionalFields=[
        ['[data-field-thick]',isOpening,'#ithick',def.thick||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS],
        ['[data-field-sill]',isWin||isBox,'#isill',def.sill||0],
        ['[data-field-depth]',isBay,'#idepth',def.depth||600]
      ];
      optionalFields.forEach(([selector,visible,inputSelector,value])=>{
        const wrap=panelContent.querySelector(selector);
        if(!visible)wrap.remove();else panelContent.querySelector(inputSelector).value=value;
      });
      panelContent.querySelector('[data-component-hint]').textContent=isOpening
        ?'门洞两侧保持原墙线连续，并自动连接门洞外侧两个端点。'
        :isWin?'窗按默认墙厚向非闭合空间偏移半墙厚及整墙厚两条窗线。':'电箱厚度默认为30mm。';
      env.panel((env.types[type]||type)+'参数',panelContent);
      const pheadEl=$('phead'),dirHeadBtn=document.getElementById('openingDirectionButtonTemplate').content.firstElementChild.cloneNode(true);
      dirHeadBtn.id='iedgeside';dirHeadBtn.dataset.v=defEdgeSide;dirHeadBtn.textContent=defEdgeSide==='left'?'从起点':'从终点';
      if(pheadEl)pheadEl.appendChild(dirHeadBtn);
      const refresh=()=>{
        const width=Number($('iw').value)||def.width,ed=Number($('iedge').value)||0,side=dirHeadBtn.dataset.v;
        const t=side==='left'?(ed+width/2)/w.len:1-(ed+width/2)/w.len;
        const thick=isOpening?(Number($('ithick')?.value)||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(isBox?30:(isWin?(w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(Number($('iheight')?.value)||w.thick||CONFIG.WALL.DEFAULT_THICKNESS)));
        env.setPreview({kind:'opening',type,wallIdx:hit.i,t:Math.max(.001,Math.min(.999,t)),width,side:env.getBlankSide(w,t),frameThick:thick,endKey:side==='left'?'a':'b'});
        env.draw();
      };
      dirHeadBtn.onclick=()=>{const v=dirHeadBtn.dataset.v==='left'?'right':'left';dirHeadBtn.dataset.v=v;dirHeadBtn.textContent=v==='left'?'从起点':'从终点';refresh();};
      ['iw','iedge','ithick','iheight'].forEach(id=>{const el=$(id);if(el)el.addEventListener('input',refresh);});
      refresh();
      $('place').onclick=()=>{
        const width=Number($('iw').value),edge2=Number($('iedge').value),side=dirHeadBtn.dataset.v;
        if(width<=0||edge2<0)return alert('请检查宽度和距边尺寸');
        const t=side==='left'?(edge2+width/2)/w.len:1-(edge2+width/2)/w.len;
        // 最后一个参数确认时统一校验：构件宽度及距边组合不得越过宿主墙线。
        if(t<=0||t>=1||width>w.len||edge2+width/2>w.len+0.01){
          env.setPreview(null);env.draw();return alert('构件超出墙体范围，未添加。请调整宽度或距边尺寸。');
        }
        const finalHeight=Number($('iheight')?.value)||Number(def.height)||0;
        const finalDepth=isBay?(Number($('idepth')?.value)||0):0;
        if(finalHeight<0||finalDepth<0)return alert('高度或深度参数无效，未添加构件。');
        env.saveUndo();
        const thick=isOpening?(Number($('ithick')?.value)||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(isBox?30:(isWin?(w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(Number($('iheight')?.value)||w.thick||CONFIG.WALL.DEFAULT_THICKNESS)));
        const newItem={type,wall:hit.i,t,width,edge:edge2,edgeSide:side,height:Number($('iheight')?.value)||Number(def.height)|| (isOpening?2100:0),
          sill:(isWin||isBox)?(Number($('isill')?.value)||0):0,depth:isBay?(Number($('idepth')?.value)||0):0,
          side:env.getBlankSide(w,t),frameThick:thick,label:env.types[type],name:type==='special'?(String(def.name||'特殊标识').trim()||'特殊标识'):''};
        if(isOpening){newItem._openingKey='opening_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);syncOpeningBridgeLine(newItem);}
        S.items.push(newItem);
        // 构件仅附着在原墙线上：添加时绝不运行墙线求交分割，也不改动宿主墙数组。
        if(isOpening)syncOpeningBridgeLine(newItem);
        env.persist();env.scheduleAutoSelect();
        if(type==='special'&&env.setMandatorySetupLock)env.setMandatorySetupLock(false);
        S.lastInputs=S.lastInputs||{};S.lastInputs[type]={width:newItem.width,height:newItem.height,sill:newItem.sill,depth:newItem.depth,edgeSide:newItem.edgeSide,side:newItem.side,thick:newItem.frameThick,name:newItem.name};
        env.setPreview(null);env.draw();env.closePanel();env.clearWallChain();env.setTool('wall');env.fitCanvas();
      };
    }

    function editPlacedItem(idx){
      const S=getState(),$=env.$,it=S.items[idx];if(!it)return;
      if(env.types[it.type]){
        const w=S.walls[it.wall];if(!w)return;
        const isBox=it.type==='powerBox'||it.type==='weakBox',isOpening=it.type==='opening';
        const isWin=['window','bay','special'].includes(it.type),isBay=it.type==='bay';
        const edge=Math.round((it.edgeSide==='right'?(1-it.t):it.t)*w.len-it.width/2),curSide=it.edgeSide==='right'?'right':'left';
        const panelContent=document.getElementById('componentEditPanelTemplate').content.cloneNode(true);
        panelContent.querySelector('#eiw').value=it.width;
        panelContent.querySelector('#eih').value=Number(it.height)||(isOpening?2100:2400);
        panelContent.querySelector('#eiedge').value=Math.max(0,edge);
        const optionalFields=[
          ['[data-field-thick]',isOpening,'#eithick',it.frameThick||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS],
          ['[data-field-sill]',isWin||isBox,'#eisill',it.sill||0],
          ['[data-field-depth]',isBay,'#eidepth',it.depth||600]
        ];
        optionalFields.forEach(([selector,visible,inputSelector,value])=>{
          const wrap=panelContent.querySelector(selector);
          if(!visible)wrap.remove();else panelContent.querySelector(inputSelector).value=value;
        });
        env.panel(env.types[it.type]+'编辑',panelContent);
        const pheadEl=$('phead'),tgSide=document.getElementById('openingDirectionButtonTemplate').content.firstElementChild.cloneNode(true);
        tgSide.id='eiside';tgSide.dataset.v=curSide;tgSide.textContent=curSide==='left'?'从起点':'从终点';
        if(pheadEl)pheadEl.appendChild(tgSide);
        const refresh=()=>{
          const width=Number($('eiw').value)||it.width,ed=Number($('eiedge').value)||0,side=tgSide.dataset.v;
          const t=side==='left'?(ed+width/2)/w.len:1-(ed+width/2)/w.len;
          const pThick=isOpening?(Number($('eithick')?.value)||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(isBox?30:(isWin?(w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS):(Number($('eih')?.value)||w.thick||CONFIG.WALL.DEFAULT_THICKNESS)));
          env.setPreview({kind:'opening',type:it.type,wallIdx:it.wall,t:Math.max(.001,Math.min(.999,t)),width,side:env.getBlankSide(w,t),frameThick:pThick,endKey:side==='left'?'a':'b'});
          env.draw();
        };
        tgSide.onclick=()=>{const v=tgSide.dataset.v==='left'?'right':'left';tgSide.dataset.v=v;tgSide.textContent=v==='left'?'从起点':'从终点';refresh();};
        ['eiw','eiedge','eih','eithick'].forEach(id=>{const el=$(id);if(el)el.addEventListener('input',refresh);});refresh();
        $('saveItem').onclick=()=>{
          const width=Number($('eiw').value),ed=Number($('eiedge').value),side=tgSide.dataset.v;
          if(width<=0||ed<0)return alert('参数无效');
          const t=side==='left'?(ed+width/2)/w.len:1-(ed+width/2)/w.len;
          if(t<=0||t>=1||width>w.len)return alert('构件超出墙体范围');
          env.saveUndo();it.width=width;it.edge=ed;it.edgeSide=side;it.t=t;
          if($('eih'))it.height=Number($('eih').value)||0;
          if($('eithick'))it.frameThick=Number($('eithick').value)||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS;
          if($('eisill'))it.sill=Number($('eisill').value)||0;
          if($('eidepth'))it.depth=Number($('eidepth').value)||0;
          if(it.type==='special')it.name=String($('eispecialName')?.value||'特殊标识').trim()||'特殊标识';
          if(isBox)it.frameThick=30;else if(isOpening)it.frameThick=Number($('eithick')?.value)||w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS;else if(isWin)it.frameThick=w.thick||S.defaultWallThick||CONFIG.WALL.DEFAULT_THICKNESS;else it.frameThick=Number($('eih')?.value)||w.thick||CONFIG.WALL.DEFAULT_THICKNESS;
          it.side=env.getBlankSide(w,t);
          if(isOpening)syncOpeningBridgeLine(it);
          S.lastInputs=S.lastInputs||{};S.lastInputs[it.type]={width:it.width,height:it.height,sill:it.sill,depth:it.depth,edgeSide:it.edgeSide,side:it.side,thick:it.frameThick,name:it.name};
          env.setPreview(null);env.persist();env.draw();env.closePanel();
        };
        const btnDel=$('delItem');
        if(btnDel)btnDel.onclick=()=>{
          env.saveUndo();
          if(typeof env.removeItemAt==='function')env.removeItemAt(idx);
          else S.items.splice(idx,1);
          env.setPreview(null);env.persist();env.draw();env.closePanel();
        };
      }else env.openPointEditor(it);
    }

    function entryDoorEditor(){
      const S=getState(),$=env.$,d=S.entryDoor;if(!d)return;
      const L=Math.round(dist(d.a,d.b));
      const panelContent=document.getElementById('entryDoorPanelTemplate').content.cloneNode(true);
      panelContent.querySelector('#entryWidth').value=d.width||L;
      panelContent.querySelector('#entryDoorHeight').value=d.height||CONFIG.DOOR.DEFAULT_HEIGHT;
      env.panel('入户门参数',panelContent);
      $('saveEntryDoor').onclick=()=>{
        const width=Math.max(CONFIG.DOOR.MIN_SIZE,Number($('entryWidth').value)||L),height=Math.max(CONFIG.DOOR.MIN_SIZE,Number($('entryDoorHeight').value)||CONFIG.DOOR.DEFAULT_HEIGHT);
        const cx=(d.a.x+d.b.x)/2,cy=(d.a.y+d.b.y)/2,dx=d.b.x-d.a.x,dy=d.b.y-d.a.y,len=Math.hypot(dx,dy)||1,ux=dx/len,uy=dy/len;
        env.saveUndo();d.a={x:cx-ux*width/2,y:cy-uy*width/2};d.b={x:cx+ux*width/2,y:cy+uy*width/2};
        d.width=Math.round(dist(d.a,d.b));d.height=height;env.persist();env.closePanel();env.draw();env.showToast('入户门参数已更新');
      };
    }

    return {getOpeningJambs,getOpeningBridgeLine,getOpeningEndpointLine,syncOpeningBridgeLine,getEntryDoorPoints,getEntryInsideSide,entryDoorGeometry,hitEntryDoor,drawEntryDoor,drawOpening,itemEditor,editPlacedItem,entryDoorEditor};
  }
  global.LinuoDoorModule={create};
})(window);


/* ===== 其它构件模块 ===== */
(function(global){
  'use strict';
  const BASE = global.LinuoBase;
  if(!BASE) throw new Error('公共基础模块 base.js 未加载');
  const CONFIG = BASE.CONFIG;

  const pointTypes=Object.freeze({drain:'马桶',floorDrain:'地漏',groundDrain:'地面下水',sewer:'立管',column:'柱',chimney:'烟道'});
  function create(env){
    function getPointPos(it){
      const base=it&&it.p;if(!base)return null;
      const mx=Number(it.marginX)||0,my=Number(it.marginY)||0;
      if(it.type==='column'||it.type==='chimney'){
        const L=Number(it.length)||it.size||CONFIG.ITEM.COLUMN_SIZE,Wd=Number(it.width)||it.size||CONFIG.ITEM.COLUMN_SIZE;
        let x0,y0;
        if(it.marginXSide==='left')x0=base.x+mx;else x0=base.x-mx-L;
        if(it.marginYSide==='top')y0=base.y-my-Wd;else y0=base.y+my;
        return {kind:'rect',x0,y0,L,W:Wd,cx:x0+L/2,cy:y0+Wd/2};
      }
      const size=Number(it.size)||CONFIG.ITEM.DRAIN_SIZE,r=size/2;
      let cx,cy;
      if(it.marginXSide==='left')cx=base.x+mx+r;else cx=base.x-mx-r;
      if(it.marginYSide==='top')cy=base.y-my-r;else cy=base.y+my+r;
      return {kind:'circle',cx,cy,r};
    }
    function getOutlinePoints(it){
      const pos=getPointPos(it);if(!pos)return [];
      if(pos.kind==='rect')return [
        {x:pos.x0,y:pos.y0},{x:pos.x0+pos.L,y:pos.y0},
        {x:pos.x0+pos.L,y:pos.y0+pos.W},{x:pos.x0,y:pos.y0+pos.W}
      ];
      return [
        {x:pos.cx-pos.r,y:pos.cy-pos.r},{x:pos.cx+pos.r,y:pos.cy-pos.r},
        {x:pos.cx+pos.r,y:pos.cy+pos.r},{x:pos.cx-pos.r,y:pos.cy+pos.r}
      ];
    }
    function wallEndBlockLengthOnWall(w,it){
      const dx=w.b.x-w.a.x,dy=w.b.y-w.a.y,len=Math.hypot(dx,dy)||1;
      const ux=Math.abs(dx/len),uy=Math.abs(dy/len);
      const objL=Math.max(0,Number(it.length)||Number(it.size)||300),objW=Math.max(0,Number(it.width)||Number(it.size)||300);
      return ux*objL+uy*objW;
    }
    function drawPointItem(it){
      const pos=getPointPos(it);if(!pos)return;
      const c=env.getCanvasContext(),scale=env.getScale(),origin=env.getOrigin(),screen=env.screen;
      const p=screen({x:pos.cx,y:pos.cy});
      c.save();c.lineWidth=1.8;c.strokeStyle='#2878df';c.fillStyle='rgba(255,255,255,.94)';
      if(pos.kind==='rect'){
        const x=origin.x+pos.x0*scale,y=origin.y-(pos.y0+pos.W)*scale,w=pos.L*scale,h=pos.W*scale;
        c.fillRect(x,y,w,h);c.strokeRect(x,y,w,h);
        if(it.type==='chimney'){
          c.beginPath();c.moveTo(x,y);c.lineTo(x+w,y+h);c.moveTo(x+w,y);c.lineTo(x,y+h);c.rect(x+w*.18,y+h*.18,w*.64,h*.64);c.stroke();
        }else{
          // 柱仅使用简洁矩形标识，不再绘制内部套框与十字线。
        }
        c.fillStyle='#0a9f60';c.font='7px -apple-system,BlinkMacSystemFont,sans-serif';c.textAlign='center';
        c.fillText(Math.round(pos.L),x+w/2,y-3);
        c.save();c.translate(x+w+5,y+h/2);c.rotate(-Math.PI/2);c.fillText(Math.round(pos.W),0,0);c.restore();
        const baseP=screen(it.p),mx=Number(it.marginX)||0,my=Number(it.marginY)||0;c.fillStyle='#e53935';
        if(mx>0){const exX=baseP.x+(it.marginXSide==='left'?mx:-mx)*scale;c.textAlign='center';c.fillText(Math.round(mx),(baseP.x+exX)/2,baseP.y+14);}
        if(my>0){const exY=baseP.y+(it.marginYSide==='top'?-my:my)*scale;c.textAlign='right';c.fillText(Math.round(my),baseP.x-6,(baseP.y+exY)/2+4);}
      }else{
        const r=Math.max(5,pos.r*scale);c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.fill();c.stroke();
        if(it.type==='sewer'){c.beginPath();c.arc(p.x,p.y,r*.68,0,Math.PI*2);c.stroke();c.beginPath();c.arc(p.x,p.y,Math.max(1.8,r*.2),0,Math.PI*2);c.stroke();}
        else if(it.type==='drain'){c.beginPath();c.ellipse(p.x,p.y,r*.48,r*.68,0,0,Math.PI*2);c.stroke();c.beginPath();c.moveTo(p.x-r*.3,p.y+r*.78);c.lineTo(p.x+r*.3,p.y+r*.78);c.stroke();}
        else if(it.type==='floorDrain'){const d=r*.58;c.beginPath();c.moveTo(p.x-d,p.y-d);c.lineTo(p.x+d,p.y+d);c.moveTo(p.x+d,p.y-d);c.lineTo(p.x-d,p.y+d);c.moveTo(p.x,p.y-r*.78);c.lineTo(p.x,p.y+r*.78);c.moveTo(p.x-r*.78,p.y);c.lineTo(p.x+r*.78,p.y);c.stroke();}
        else if(it.type==='groundDrain'){c.beginPath();c.arc(p.x,p.y,r*.55,0,Math.PI*2);c.stroke();c.lineWidth=2;c.beginPath();c.moveTo(p.x-r*.55,p.y);c.lineTo(p.x+r*.55,p.y);c.moveTo(p.x,p.y-r*.55);c.lineTo(p.x,p.y+r*.55);c.stroke();}
      }
      // 画布仅显示构件图形与尺寸，不显示构件名称。
      c.restore();
    }
    function openPointEditor(it){
      const S=env.getState(),$=env.$;
      env.setPointEditIndex(S.items.indexOf(it));
      if(it.type==='floorDrain')it.size=CONFIG.ITEM.FLOOR_DRAIN_SIZE;
      if(it.type==='drain')it.size=CONFIG.ITEM.DRAIN_SIZE;
      if(it.type==='groundDrain'&&!it.size)it.size=CONFIG.ITEM.DRAIN_SIZE;
      const editSnapshot=JSON.stringify(S),isRect=it.type==='column'||it.type==='chimney';
      const panelContent=document.getElementById('pointItemEditorPanelTemplate').content.cloneNode(true);
      panelContent.querySelector('#dn').value=it.label||pointTypes[it.type];
      if(isRect){
        panelContent.querySelector('#dlen').value=it.length||it.size||CONFIG.ITEM.COLUMN_SIZE;
        panelContent.querySelector('#dwid').value=it.width||it.size||CONFIG.ITEM.COLUMN_SIZE;
        panelContent.querySelector('[data-point-diameter]').remove();
      }else if(it.type==='sewer'||it.type==='groundDrain'){
        panelContent.querySelector('[data-point-length]').remove();
        panelContent.querySelector('[data-point-width]').remove();
        const dia=panelContent.querySelector('#ddia');
        if(it.type==='groundDrain')dia.querySelector('option[value="200"]').remove();
        dia.value=String(it.size||CONFIG.ITEM.DRAIN_SIZE);
      }else{
        panelContent.querySelector('[data-point-length]').remove();
        panelContent.querySelector('[data-point-width]').remove();
        panelContent.querySelector('[data-point-diameter]').remove();
      }
      env.panel(pointTypes[it.type]+'标注',panelContent);
      const refresh=(keepId=null)=>{
        if($('dlen'))it.length=Math.max(1,Number($('dlen').value)||it.length);
        if($('dwid'))it.width=Math.max(1,Number($('dwid').value)||it.width);
        if($('ddia'))it.size=Math.max(1,Number($('ddia').value)||it.size);
        it.label=$('dn').value;
        const margins=env.getPointMargins?env.getPointMargins(it):{x:0,y:0};
        if($('dleft')&&keepId!=='dleft')$('dleft').value=margins.x;
        if($('dtop')&&keepId!=='dtop')$('dtop').value=margins.y;
        // 参数编辑期间使用红色轮廓预览，长度、宽度和位置均实时反映。
        env.setPreview({kind:'point',it:{...it,p:{...it.p}}});env.draw();
      };
      const applyMargin=(id,axis)=>{
        const el=$(id);if(!el)return;
        const value=Number(el.value);
        if(!Number.isFinite(value)||value<0)return;
        if(typeof env.setPointMargin==='function')env.setPointMargin(it,axis,value);
        refresh(id);
      };
      ['dlen','dwid','ddia','dn'].forEach(id=>{
        const el=$(id);if(el){el.addEventListener('input',()=>refresh(id));el.addEventListener('change',()=>refresh(id));}
      });
      $('dleft')?.addEventListener('input',()=>applyMargin('dleft','horizontal'));
      $('dleft')?.addEventListener('change',()=>applyMargin('dleft','horizontal'));
      $('dtop')?.addEventListener('input',()=>applyMargin('dtop','vertical'));
      $('dtop')?.addEventListener('change',()=>applyMargin('dtop','vertical'));
      refresh();
      const btnSave=$('dsave')||document.querySelector('#globalActions #dsave');
      if(btnSave)btnSave.onclick=()=>{
        it.label=$('dn').value;
        if($('dlen'))it.length=Number($('dlen').value)||it.length;
        if($('dwid'))it.width=Number($('dwid').value)||it.width;
        if($('ddia'))it.size=Number($('ddia').value)||it.size;
        // 同类型点状构件记忆：柱子/烟道分别记住长度和宽度，圆形构件记住管径。
        S.lastInputs=S.lastInputs||{};
        const memory={label:it.label};
        if(isRect){memory.length=it.length;memory.width=it.width;}
        else if(Number(it.size)>0){memory.size=it.size;}
        S.lastInputs[it.type]=memory;
        // 边距是实时测量结果，不写入构件定位字段 marginX/marginY。
        const now=JSON.stringify(S);if(now!==editSnapshot)env.pushUndoSnapshot(editSnapshot);
        env.setPreview(null);env.persist();env.draw();env.closePanel();env.setTool('select');env.fitCanvas();
      };
    }

    return {getPointPos,getOutlinePoints,wallEndBlockLengthOnWall,drawPointItem,openPointEditor,pointTypes};
  }
  global.LinuoOtherModule={create,pointTypes};
})(window);


/* ===== 导入导出模块 ===== */
/* 立诺量房导入导出模块：统一负责 Blob 下载、DXF 构建及 JSON 导入/导出。 */
(function(global){
  'use strict';
  function create(env){
    const $=env.$;
    const getState=()=>env.getState();

    function downloadFileBlob(blob,filename){
      let url=null,a=null;
      try{
        if(!blob||typeof global.Blob==='undefined')throw new Error('导出文件数据无效');
        if(global.navigator&&global.navigator.msSaveOrOpenBlob){global.navigator.msSaveOrOpenBlob(blob,filename);return true;}
        if(!global.URL||typeof global.URL.createObjectURL!=='function')throw new Error('当前浏览器不支持文件下载');
        url=global.URL.createObjectURL(blob);
        a=global.document.createElement('a');
        a.href=url;a.download=filename;a.rel='noopener';
        a.className='offscreen-download-link';
        (global.document.body||global.document.documentElement).appendChild(a);
        // 必须在按钮的同步点击调用栈内立即触发，不能先经过异步分享或文件选择流程。
        a.click();
        global.setTimeout(()=>{
          try{if(a&&a.parentNode)a.parentNode.removeChild(a);}catch(e){}
          try{if(url)global.URL.revokeObjectURL(url);}catch(e){}
        },30000);
        return true;
      }catch(err){
        console.error('文件下载调用失败',err);
        try{if(a&&a.parentNode)a.parentNode.removeChild(a);}catch(e){}
        try{if(url&&global.URL)global.URL.revokeObjectURL(url);}catch(e){}
        return false;
      }
    }

    function exportDXF(){
      try{
        const S=getState();
        const dxfText=env.ScribeEngine.buildDXF(S,{
          types:env.types,pointTypes:env.pointTypes,posOnWall:env.posOnWall,
          getPointPos:env.getPointPos,getOpeningJambs:env.getOpeningJambs,
          dxfLabel:env.dxfLabel,getBlankSide:env.getBlankSide,
          entryDoorGeometry:env.entryDoorGeometry,
          entryDoorEndpointConnected:env.entryDoorEndpointConnected,
          entryDoorEndpointIsClosedRegion:env.entryDoorEndpointIsClosedRegion
        });
        if(typeof dxfText!=='string'||!dxfText.includes('0\r\nEOF')&&!dxfText.includes('0\nEOF'))throw new Error('DXF内容生成不完整');
        const blob=new global.Blob([dxfText],{type:'application/dxf;charset=utf-8'});
        const ok=downloadFileBlob(blob,'DXF_'+env.ScribeEngine.safeExportName(S.projectName||'立诺量房平面图')+'.dxf');
        if(ok)env.showToast('DXF下载已触发，请查看浏览器下载记录');
        else alert('DXF文件已生成，但浏览器未能触发下载，请使用Chrome或Edge重试。');
        return !!ok;
      }catch(err){
        console.error('DXF导出失败',err);
        alert('DXF导出失败：'+(err&&err.message?err.message:err));
        return false;
      }
    }

    function hasMeasurePermission(permission) {
      if (global.LinuoAccount && typeof global.LinuoAccount.hasPermission === 'function') {
        return global.LinuoAccount.hasPermission(permission) === true;
      }
      return !!(global.currentMeasurePermissions && global.currentMeasurePermissions[permission] === true);
    }

    function requireMeasurePermission(permission, label) {
      if (!hasMeasurePermission(permission)) {
        throw new Error(`当前账号没有${label}权限，请联系管理员调整 zhanghao.json`);
      }
    }

    async function exportJSON(){
      requireMeasurePermission('backupToFile', '本地导出');
      try{
        const S=getState();
        let payload;
        const choice=global.LinuoDialog?await global.LinuoDialog.show('导出 JSON','请选择需要导出的内容：',[
          {label:'导出全部',value:'all',primary:true},{label:'导出当前',value:'current'},{label:'取消',value:'cancel'}
        ]):'current';
        if(choice==='cancel'||choice===false)return false;
        const stamp=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return '图纸_'+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'_'+p(d.getHours())+p(d.getMinutes());};
        if(choice==='current'){
          // 导出副本必须带图纸名称；原项目没有名称时以导出文件名作为图纸名称写入 JSON。
          const exportState=Object.assign({},S);
          const currentName=String(S.projectName||'').trim();
          exportState.projectName=(!currentName||currentName==='未命名图纸'||currentName==='立诺量房项目')?stamp():currentName;
          payload=JSON.parse(env.ScribeEngine.serializeJSON(exportState,{app:'立诺量房',version:'V0.45',schema:4,exportedAt:new Date().toISOString()}));
        }else{
          let records=[];try{records=JSON.parse(global.localStorage.getItem('linuo_measure_projects_v1')||'[]');}catch(e){}
          if(!Array.isArray(records)||!records.length)records=[S];
          records=records.map((r,i)=>Object.assign({},r,{projectName:String(r&&r.projectName||'').trim()||('图纸_'+(i+1))}));
          payload={__meta:{app:'立诺量房',version:'V0.45',schema:4,exportedAt:new Date().toISOString(),type:'project_collection'},projects:records};
        }
        const jsonText=JSON.stringify(payload,null,2);
        JSON.parse(jsonText);
        const blob=new global.Blob([jsonText],{type:'application/json;charset=utf-8'});
        const name=payload.projects?'全部图纸记录':'当前图纸';
        const drawingName=payload.projects?'多图纸':payload.projectName;
        const ok=downloadFileBlob(blob,'JSON_'+env.ScribeEngine.safeExportName(name+'_'+drawingName)+'.json');
        if(ok)env.showToast('JSON下载已触发，图纸名称已写入文件');
        else alert('JSON文件已生成，但浏览器未能触发下载，请使用Chrome或Edge重试。');
        return !!ok;
      }catch(err){
        console.error('JSON导出失败',err);
        alert('JSON导出失败：'+(err&&err.message?err.message:err));
        return false;
      }
    }

    async function importJSONData(input,sourceFileName=''){
      requireMeasurePermission('loadFromFile', '本地导入');
      let raw;
      if(typeof input==='string'){
        const jsonText=input.replace(/^\uFEFF/,'').trim();
        raw=JSON.parse(jsonText);
      }else raw=input;
      if(Array.isArray(raw))raw={projects:raw};
      if(raw&&Array.isArray(raw.projects)){
        if(!raw.projects.length)throw new Error('JSON中没有可导入的图纸记录');
        const names=raw.projects.map((p,i)=>(i+1)+'. '+(p.projectName||'未命名图纸')).join('\\n');
        const picked=global.LinuoDialog?await global.LinuoDialog.input('选择导入图纸','请输入要导入的序号：\\n'+names,'1'): '1';
        if(picked===null)return null;
        const n=Number(picked);if(!Number.isInteger(n)||n<1||n>raw.projects.length)throw new Error('图纸序号无效');
        raw=raw.projects[n-1];
      }
      if(raw&&raw.state&&typeof raw.state==='object')raw=raw.state;
      if(raw&&raw.data&&typeof raw.data==='object')raw=raw.data;
      if(raw&&raw.project&&typeof raw.project==='object')raw=raw.project;
      if(raw&&raw.payload&&typeof raw.payload==='object')raw=raw.payload;
      if(!raw||typeof raw!=='object')throw new Error('JSON内容不是有效的图纸对象');
      if(!Array.isArray(raw.walls)&&raw.state&&Array.isArray(raw.state.walls))raw=raw.state;
      if(!Array.isArray(raw.walls))throw new Error('JSON缺少有效的墙体数组（walls）');
      const current=getState();
      const importMode=global.LinuoDialog?await global.LinuoDialog.show('导入方式','默认采用合并模式：导入墙线、构件、文字和尺寸追加到当前图纸，不清除现有内容。同名或重叠内容不会自动去重。',[
        {label:'合并导入（默认）',value:'merge',primary:true},{label:'覆盖当前图纸',value:'replace'},{label:'取消',value:'cancel'}
      ]):'merge';
      if(importMode==='cancel'||importMode===false)return null;
      const doMerge=importMode!=='replace';
      const currentWalls=Array.isArray(current.walls)?current.walls:[];
      const rawDefaultThick=Number(raw.defaultWallThick);
      const importedDefaultThick=rawDefaultThick>0?((!raw.wallThicknessDefaultUpgraded&&rawDefaultThick===120)?220:rawDefaultThick):220;
      const walls=raw.walls.filter(w=>w&&w.a&&w.b&&!w.openingJamb).map(w=>{
        const a={x:Number(w.a.x)||0,y:Number(w.a.y)||0},b={x:Number(w.b.x)||0,y:Number(w.b.y)||0};
        const len=Number(w.len);
        return Object.assign({},w,{a,b,len:Number.isFinite(len)&&len>0?len:env.distance(a,b),thick:Number(w.thick)||importedDefaultThick,arc:!!w.arc,bulge:Number(w.bulge)||0});
      });
      const importedItems=Array.isArray(raw.items)?raw.items.map(it=>{
        const item=Object.assign({},it);
        // 合并时墙体追加在原墙体后面，必须同步平移构件的墙索引。
        if(doMerge&&Number.isInteger(item.wall))item.wall+=currentWalls.length;
        if(doMerge&&Number.isInteger(item.attachedWall))item.attachedWall+=currentWalls.length;
        return item;
      }):[];
      const importedTexts=Array.isArray(raw.texts)?raw.texts.map(t=>Object.assign({},t)):[];
      const importedMeasures=Array.isArray(raw.measures)?raw.measures.filter(m=>m&&m.a&&m.b):[];
      env.saveUndo();
      const next=Object.assign({},current,raw,{
        walls:doMerge?[...currentWalls,...walls]:walls,
        items:doMerge?[...(Array.isArray(current.items)?current.items:[]),...importedItems]:importedItems,
        texts:doMerge?[...(Array.isArray(current.texts)?current.texts:[]),...importedTexts]:importedTexts,
        measures:doMerge?[...(Array.isArray(current.measures)?current.measures:[]),...importedMeasures]:importedMeasures,
        height:doMerge?(Number(current.height)||Number(raw.height)||CONFIG.WALL.DEFAULT_HEIGHT):(Number(raw.height)>0?Number(raw.height):CONFIG.WALL.DEFAULT_HEIGHT),
        defaultWallThick:doMerge?(Number(current.defaultWallThick)||importedDefaultThick):importedDefaultThick,
        wallThicknessDefaultUpgraded:true,
        lastInputs:doMerge?Object.assign({},current.lastInputs||{},raw.lastInputs||{}):(raw.lastInputs&&typeof raw.lastInputs==='object'?raw.lastInputs:{}),
        btService:raw.btService||current.btService||'3ab10100-f831-4395-b29d-570977d5bf94',
        btChar:raw.btChar||current.btChar||'3ab10101-f831-4395-b29d-570977d5bf94',
        btDeviceId:raw.btDeviceId||current.btDeviceId||null,
        projectName:doMerge?(String(current.projectName||'').trim()||String(raw.projectName||'').trim()||String(sourceFileName||'').trim()||'未命名图纸'):(String(raw.projectName||'').trim()||String(sourceFileName||'').trim()||'未命名图纸'),
        roomNames:doMerge?Object.assign({},current.roomNames||{},raw.roomNames||{}):(raw.roomNames&&typeof raw.roomNames==='object'?raw.roomNames:{}),
        // 当前数据结构只支持一个入户门；合并时保留当前门，如当前没有则采用导入门。
        entryDoor:doMerge?(current.entryDoor||(raw.entryDoor&&raw.entryDoor.a&&raw.entryDoor.b?Object.assign({},raw.entryDoor,{a:{...raw.entryDoor.a},b:{...raw.entryDoor.b}}):null)):(raw.entryDoor&&raw.entryDoor.a&&raw.entryDoor.b?Object.assign({},raw.entryDoor,{a:{...raw.entryDoor.a},b:{...raw.entryDoor.b}}):null)
      });
      delete next.__meta;
      env.setState(next);
      env.normalizeLegacyItems();
      const S=getState();
      // 导入只恢复数据，不运行旧版门洞桥接线/全局求交算法；这两项会改写墙数组，
      // 造成导入后墙线被拆段、构件索引错位甚至出现空白。构件仅保留附着引用与参数。
      (S.walls||[]).forEach(w=>{if(w&&Object.prototype.hasOwnProperty.call(w,'openingHostKey'))delete w.openingHostKey;});
      (S.items||[]).forEach(it=>{
        if(!it||typeof it!=='object')return;
        if(it.type==='opening'&&!it._openingKey)it._openingKey='opening_import_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
        if(Number.isInteger(it.wall)&&it.wall>=S.walls.length)it.wall=-1;
        if(Number.isInteger(it.attachedWall)&&it.attachedWall>=S.walls.length)it.attachedWall=-1;
      });
      env.clearWallChain();
      env.resetImportInteraction();
      if($('heightInp'))$('heightInp').value=S.height;
      if($('projectNameInp'))$('projectNameInp').value=S.projectName;
      env.persist();env.closePanel();env.fitCanvas();env.draw();env.showToast(doMerge?'JSON已合并到当前图纸':'JSON已覆盖当前图纸');
      return S;
    }

        // ============================================================
    // 云端备份 / 恢复
    // 云端按账号独立保存：shuju/{companyId}/celiang/{username}.json
    // ============================================================

    const CLOUD_PROJECTS_KEY = 'linuo_measure_projects_v1';
    const CLOUD_MANAGEMENT_USERS = ['admin', 'qiyu'];
    const CLOUD_MANAGEMENT_COMPANY = 'linuo';

    function cloneCloudValue(value) {
      return value == null ? value : JSON.parse(JSON.stringify(value));
    }

    // 读取本地已保存图纸
    function readLocalProjectRecords() {
      try {
        const value = JSON.parse(
          global.localStorage.getItem(CLOUD_PROJECTS_KEY) || '[]'
        );

        return Array.isArray(value)
          ? value.filter(item =>
              item &&
              typeof item === 'object' &&
              Array.isArray(item.walls)
            ).map(cloneCloudValue)
          : [];

      } catch (error) {
        console.warn('[云恢复] 本地图纸列表读取失败：', error);
        return [];
      }
    }

    // 写入本地图纸列表
    function writeLocalProjectRecords(records) {
      if (!Array.isArray(records)) {
        throw new Error('本地图纸列表格式不正确');
      }

      global.localStorage.setItem(
        CLOUD_PROJECTS_KEY,
        JSON.stringify(records)
      );
    }

    // 获取图纸唯一识别标记
    function projectRecordKey(record) {
      const name = String(
        record && record.projectName || ''
      ).trim().toLocaleLowerCase();

      if (name) return 'name:' + name;

      return record && record.id != null
        ? 'id:' + String(record.id)
        : '';
    }

    // 获取图纸保存时间
    function projectRecordTime(record) {
      const value = record && (
        record.savedAt ||
        record.updatedAt ||
        record.modifiedAt ||
        record.exportedAt
      );

      const time = value ? new Date(value).getTime() : 0;

      return Number.isFinite(time) ? time : 0;
    }

    // 合并图纸：保留本地独有图纸，同名图纸优先保留保存时间较新的版本
    function mergeProjectRecords(localRecords, cloudRecords) {
      const result = [];
      const indexMap = new Map();

      [
        ...(Array.isArray(localRecords) ? localRecords : []),
        ...(Array.isArray(cloudRecords) ? cloudRecords : [])
      ].forEach(item => {

        if (!item || !Array.isArray(item.walls)) return;

        const copy = cloneCloudValue(item);
        const key = projectRecordKey(copy);

        if (!key) {
          result.push(copy);
          return;
        }

        if (!indexMap.has(key)) {
          indexMap.set(key, result.length);
          result.push(copy);
          return;
        }

        const index = indexMap.get(key);

        if (
          projectRecordTime(copy) >=
          projectRecordTime(result[index])
        ) {
          result[index] = copy;
        }
      });

      return result;
    }

    // 获取 file_link.php 地址
    // 优先使用 yun.js 中的统一云端配置
    function getMeasureFileLinkBase() {

      if (global.FILE_LINK_URL) {
        return String(global.FILE_LINK_URL).replace(/\/+$/, '');
      }

      const dataBase =
        global.DATA_API_BASE ||
        (
          global.CLOUD_CONFIG_MANAGER &&
          global.CLOUD_CONFIG_MANAGER.GONG_YONG_URL
        );

      if (dataBase) {
        return String(dataBase).replace(/\/+$/, '') +
          '/file_link.php';
      }

      // 与量房登录模块使用相同的接口
      return '/data-api/file_link.php';
    }

    // 构建云端读取地址
    function buildMeasureCloudReadUrl(filePath) {

      if (typeof global.buildFileLinkUrl === 'function') {
        return global.buildFileLinkUrl('read', filePath);
      }

      const base = getMeasureFileLinkBase();

      return base +
        (base.includes('?') ? '&' : '?') +
        'action=read&file=' + encodeURIComponent(filePath);
    }

    // 云端读取 JSON
    async function readMeasureCloudJson(filePath) {

      const response = await global.fetch(
        buildMeasureCloudReadUrl(filePath),
        {
          method: 'GET',
          cache: 'no-cache',
          mode: 'cors',
          credentials: 'omit',
          headers: {
            'Accept': 'application/json'
          }
        }
      );

      if (!response.ok) {
        const detail = await response.text().catch(() => '');

        throw new Error(
          response.status === 404
            ? '云端尚无量房备份文件'
            : `云端读取失败（HTTP ${response.status}）` +
              (detail ? '：' + detail : '')
        );
      }

      return await response.json();
    }

    // 云端写入 JSON
    // 参照 yun.js 的 file_link.php POST 写入方式
    async function writeMeasureCloudJson(filePath, data) {

      const base = getMeasureFileLinkBase();

      const url = base +
        (base.includes('?') ? '&' : '?') +
        'action=write&file=' + encodeURIComponent(filePath);

      const response = await global.fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(data),
        mode: 'cors',
        credentials: 'omit'
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');

        throw new Error(
          `云端写入失败（HTTP ${response.status}）` +
          (detail ? '：' + detail : '')
        );
      }

      const result = await response.json();

      if (result && result.success === false) {
        throw new Error(result.error || '云端返回写入失败');
      }

      return result;
    }

    // 从账号 JSON 中寻找对应账号
 // 从账号 JSON 的 builtInUsers 中精确查找账号
function findMeasureAccountRecord(data, account) {

  const target = String(account || '').trim().toLowerCase();

  if (!target || !data) return null;

  // 兼容不同层级的账号数据包装
  const containers = [
    data,
    data.data,
    data.result,
    data.payload
  ].filter(Boolean);

  for (const container of containers) {

    if (Array.isArray(container)) {

      const found = container.find(user =>
        user &&
        typeof user === 'object' &&
        String(user.username || '').trim().toLowerCase() === target
      );

      if (found) return found;
    }

    if (typeof container !== 'object') continue;

    // 优先检查真正的账号列表
    const users = container.builtInUsers;

    if (Array.isArray(users)) {

      const found = users.find(user =>
        user &&
        typeof user === 'object' &&
        String(user.username || '').trim().toLowerCase() === target
      );

      if (found) {
        console.log('[云备份] 已从 builtInUsers 找到账号', {
          username: found.username,
          companyId: found.companyId || ''
        });

        return found;
      }
    }

    // 兼容以账号名作为键的对象
    if (
      users &&
      typeof users === 'object' &&
      !Array.isArray(users)
    ) {
      const found = users[target] ||
        Object.entries(users).find(
          ([key]) => key.trim().toLowerCase() === target
        )?.[1];

      if (found && typeof found === 'object') {
        return found;
      }
    }
  }

  console.error('[云备份] builtInUsers 中没有找到账号：', target);

  return null;
}

    // 验证公司ID，防止路径异常
    function validateCompanyId(value) {

      const id = String(value == null ? '' : value).trim();

      if (!id || !/^[A-Za-z0-9_]+$/.test(id)) {
        throw new Error(
          '账号没有有效的公司ID，或公司ID格式不正确'
        );
      }

      return id;
    }

    // 自动识别当前登录账号对应的公司ID
 // 自动识别当前登录用户所属公司
async function resolveMeasureCompanyId() {

  // 1. 获取当前登录账号
  const account = String(
    global.currentMeasureAccount ||
    (() => {
      try {
        return global.sessionStorage.getItem('loginUsername') || '';
      } catch (e) {
        return '';
      }
    })()
  ).trim();

  if (!account) {
    throw new Error('没有获取到当前登录账号，请重新登录');
  }

  const accountKey = account.toLowerCase();

  // 2. 管理账号固定使用 linuo 公司目录
  if (['admin', 'qiyu'].includes(accountKey)) {

    global.currentMeasureCompanyId = 'linuo';
    global.currentMeasureCompanyAccount = accountKey;

    console.log('[云备份] 管理账号，使用公司ID：linuo');

    return 'linuo';
  }

  // 3. 首先检查当前登录会话中的用户对象
  let userRecord = null;

  if (
    global.currentMeasureUser &&
    String(global.currentMeasureUser.username || '').trim().toLowerCase() === accountKey
  ) {
    userRecord = global.currentMeasureUser;
  }

  // 4. 检查已有公司ID缓存，但必须确认账号一致
  if (!userRecord) {

    const currentUser = global.currentUser;

    if (
      currentUser &&
      String(currentUser.username || '').trim().toLowerCase() === accountKey &&
      currentUser.companyId
    ) {
      userRecord = currentUser;
    }
  }

  // 5. 本地缓存只允许匹配同一个账号
  let cachedCompanyId = '';

  if (
    String(global.currentMeasureCompanyAccount || '').toLowerCase() === accountKey
  ) {
    cachedCompanyId = global.currentMeasureCompanyId || '';
  }

  // 6. 缓存中已有有效公司ID，直接使用
  if (userRecord && userRecord.companyId) {
    cachedCompanyId = userRecord.companyId;
  }

  if (cachedCompanyId) {

    const validId = validateCompanyId(cachedCompanyId);

    global.currentMeasureCompanyId = validId;
    global.currentMeasureCompanyAccount = accountKey;

    console.log('[云备份] 从当前账号信息获取公司ID：', validId);

    return validId;
  }

  // 7. 直接读取云端真实账号文件
  console.log('[云备份] 正在读取 shuju/zhanghao.json');

  const accountData = await readMeasureCloudJson(
    'shuju/zhanghao.json'
  );

  if (!accountData) {
    throw new Error('云端账号文件读取失败');
  }

  // 8. 只从 builtInUsers 精确匹配
  userRecord = findMeasureAccountRecord(
    accountData,
    account
  );

  if (!userRecord) {
    throw new Error(
      `账号 ${account} 已登录，但云端 builtInUsers 中没有找到该账号记录`
    );
  }

  // 9. 直接获取账号对象里的 companyId
  const companyId =
    userRecord.companyId ||
    userRecord.companyID ||
    userRecord.company_id ||
    '';

  if (!companyId) {

    console.error('[云备份] 找到账号，但缺少公司ID字段：', {
      username: userRecord.username,
      availableFields: Object.keys(userRecord)
    });

    throw new Error(
      `已找到账号 ${account}，但其账号记录没有 companyId，请检查账号管理中的公司归属`
    );
  }

  // 10. 验证并保存公司ID
  const validId = validateCompanyId(companyId);

  global.currentMeasureCompanyId = validId;
  global.currentMeasureCompanyAccount = accountKey;

  // 同步保存到当前会话，供其他云端功能复用
  try {
    global.sessionStorage.setItem('companyId', validId);
    global.sessionStorage.setItem('loginUsername', account);
  } catch (e) {}

  console.log('[云备份] 公司账号识别成功：', {
    username: account,
    companyId: validId
  });

  return validId;
}

    // 按登录用户 ID 分别保存，避免同公司账号相互覆盖。
    function getMeasureCloudFilePath(companyId) {
      const account = String(
        global.currentMeasureAccount ||
        (() => { try { return global.sessionStorage.getItem('loginUsername') || ''; } catch (e) { return ''; } })()
      ).trim();
      if (!account || !/^[A-Za-z0-9_-]+$/.test(account)) {
        throw new Error('当前登录账号 ID 不符合云端文件名要求');
      }
      return `shuju/${validateCompanyId(companyId)}/celiang/${account}.json`;
    }

    // 兼容旧版 JSON 包装结构
    function unwrapMeasureProject(value) {

      let item = value;

      if (
        item &&
        item.state &&
        typeof item.state === 'object' &&
        Array.isArray(item.state.walls)
      ) {
        item = item.state;
      }

      if (
        item &&
        item.data &&
        typeof item.data === 'object' &&
        Array.isArray(item.data.walls)
      ) {
        item = item.data;
      }

      if (
        item &&
        item.project &&
        typeof item.project === 'object' &&
        Array.isArray(item.project.walls)
      ) {
        item = item.project;
      }

      return item &&
        typeof item === 'object' &&
        Array.isArray(item.walls)
        ? cloneCloudValue(item)
        : null;
    }

    // 整理云端备份数据
    function normalizeMeasureCloudBackup(raw) {

      let data = raw;

      if (
        data &&
        data.data &&
        typeof data.data === 'object' &&
        !Array.isArray(data.data)
      ) {
        data = data.data;
      }

      if (
        data &&
        data.payload &&
        typeof data.payload === 'object'
      ) {
        data = data.payload;
      }

      if (!data || typeof data !== 'object') {
        throw new Error('云端备份内容不是有效的 JSON 对象');
      }

      let projects = Array.isArray(data.projects)
        ? data.projects.map(unwrapMeasureProject).filter(Boolean)
        : [];

      let currentProject = unwrapMeasureProject(
        data.currentProject ||
        data.activeProject ||
        data.current ||
        data.state ||
        data.project
      );

      if (!currentProject && Array.isArray(data.walls)) {
        currentProject = unwrapMeasureProject(data);
      }

      if (!projects.length && currentProject) {
        projects = [cloneCloudValue(currentProject)];
      }

      if (!currentProject && projects.length) {
        currentProject = projects.slice().sort(
          (a, b) => projectRecordTime(b) - projectRecordTime(a)
        )[0];
      }

      if (!projects.length || !currentProject) {
        throw new Error(
          '云端文件中没有有效的量房图纸（缺少 walls 数组）'
        );
      }

      if (
        !projects.some(item =>
          projectRecordKey(item) &&
          projectRecordKey(item) ===
            projectRecordKey(currentProject)
        )
      ) {
        projects.push(cloneCloudValue(currentProject));
      }

      return {
        projects,
        currentProject,
        backupTime:
          data.backupTime ||
          data.exportedAt ||
          (data.__meta && data.__meta.exportedAt) ||
          ''
      };
    }

    // 统一提示
    async function showMeasureCloudMessage(title, message) {

      if (
        global.LinuoDialog &&
        typeof global.LinuoDialog.show === 'function'
      ) {
        return global.LinuoDialog.show(
          title,
          message,
          [{ label: '知道了', value: true, primary: true }]
        );
      }

      if (typeof global.alert === 'function') {
        global.alert(title + '\n' + message);
      }
    }

    // ==================== 云备份 ====================
    async function cloudBackup() {

      try {
        requireMeasurePermission('serverUpload', '云备份');

        const companyId = await resolveMeasureCompanyId();
        const filePath = getMeasureCloudFilePath(companyId);

        const now = new Date().toISOString();

        // 当前正在编辑的图纸
        const currentProject = cloneCloudValue(getState());

        if (
          !currentProject ||
          !Array.isArray(currentProject.walls)
        ) {
          throw new Error('当前图纸数据无效，无法备份');
        }

        currentProject.savedAt = now;

        // 当前画布 + 所有本地已保存图纸
        const projects = mergeProjectRecords(
          readLocalProjectRecords(),
          [currentProject]
        );

        const payload = {
          __meta: {
            app: '立诺量房',
            version: 'V0.46',
            schema: 1,
            type: 'measure_cloud_backup',
            companyId,
            account: String(global.currentMeasureAccount || ''),
            exportedAt: now
          },

          backupTime: now,
          currentProject,
          projects
        };

        await writeMeasureCloudJson(filePath, payload);

        try {
          global.localStorage.setItem(
            'lastMeasureCloudBackupTime',
            now
          );
        } catch (error) {}

        if (env.showToast) {
          env.showToast(
            '云备份成功，共备份 ' + projects.length + ' 份图纸'
          );
        }

        await showMeasureCloudMessage(
          '云备份完成',
          '已备份完成'
        );

        return true;

      } catch (error) {

        console.error('[量房云备份] 失败：', error);

        await showMeasureCloudMessage(
          '云备份失败',
          error && error.message ? error.message : String(error)
        );

        return false;
      }
    }

    // ==================== 云恢复 ====================
    async function cloudRestore() {

      try {
        requireMeasurePermission('serverLoad', '云恢复');

        const companyId = await resolveMeasureCompanyId();
        const filePath = getMeasureCloudFilePath(companyId);

        // 下载云端备份
        const raw = await readMeasureCloudJson(filePath);
        const cloud = normalizeMeasureCloudBackup(raw);

        // 显示两种恢复模式
        const mode = global.LinuoDialog
          ? await global.LinuoDialog.show(
              '选择云恢复方式',

              `云端备份：${cloud.projects.length} 份图纸\n` +
              `备份时间：${cloud.backupTime ? new Date(cloud.backupTime).toLocaleString() : '未记录'}\n\n` +
              '合并恢复：保留本地独有图纸，按图纸名称合并；保留当前正在编辑的画布。\n' +
              '覆盖恢复：用云端图纸列表和当前图纸替换本地数据。',

              [
                {
                  label: '合并恢复',
                  value: 'merge',
                  primary: true
                },
                {
                  label: '覆盖恢复',
                  value: 'overwrite'
                },
                {
                  label: '取消',
                  value: 'cancel'
                }
              ]
            )
          : 'merge';

        if (!mode || mode === 'cancel') {
          return false;
        }

        // ---------- 合并恢复 ----------
        if (mode === 'merge') {

          const localRecords = readLocalProjectRecords();
          const localCurrent = cloneCloudValue(getState());

          if (
            localCurrent &&
            Array.isArray(localCurrent.walls)
          ) {
            const existing = localRecords.find(
              item =>
                projectRecordKey(item) ===
                projectRecordKey(localCurrent)
            );

            // 沿用真实保存时间，不虚构最新时间
            if (existing && existing.savedAt) {
              localCurrent.savedAt = existing.savedAt;
            }

            localRecords.push(localCurrent);
          }

          const merged = mergeProjectRecords(
            localRecords,
            cloud.projects
          );

          writeLocalProjectRecords(merged);

          if (env.persist) env.persist();

          if (env.showToast) {
            env.showToast(
              '云恢复合并完成，共 ' + merged.length + ' 份图纸'
            );
          }

          await showMeasureCloudMessage(
            '云恢复完成',
            `合并成功。\n` +
            `本地独有图纸已保留，云端图纸已合并到“打开”列表。\n` +
            `当前正在编辑的画布没有被覆盖。\n` +
            `共 ${merged.length} 份图纸。`
          );

          return true;
        }

        // ---------- 覆盖恢复 ----------
        const replacement = unwrapMeasureProject(
          cloud.currentProject
        );

        if (!replacement) {
          throw new Error('云端备份缺少可恢复的当前图纸');
        }

        // 先保存撤销快照
        if (env.saveUndo) env.saveUndo();

        // 替换全部本地图纸记录
        writeLocalProjectRecords(
          cloud.projects.map(cloneCloudValue)
        );

        // 替换当前画布
        env.setState(replacement);

        if (env.normalizeLegacyItems) {
          env.normalizeLegacyItems();
        }

        if (env.clearWallChain) {
          env.clearWallChain();
        }

        if (env.resetImportInteraction) {
          env.resetImportInteraction();
        }

        if ($('heightInp')) {
          $('heightInp').value = getState().height || CONFIG.WALL.DEFAULT_HEIGHT;
        }

        if ($('projectNameInp')) {
          $('projectNameInp').value =
            getState().projectName || '未命名图纸';
        }

        if (env.persist) env.persist();
        if (env.closePanel) env.closePanel();
        if (env.fitCanvas) env.fitCanvas();
        if (env.draw) env.draw();

        if (env.showToast) {
          env.showToast('云端数据已覆盖恢复');
        }

        await showMeasureCloudMessage(
          '云恢复完成',
          `覆盖恢复成功。\n已恢复 ${cloud.projects.length} 份图纸，并替换当前画布。`
        );

        return true;

      } catch (error) {

        console.error('[量房云恢复] 失败：', error);

        await showMeasureCloudMessage(
          '云恢复失败',
          error && error.message ? error.message : String(error)
        );

        return false;
      }
    }

    return {
      downloadFileBlob,
      exportDXF,
      exportJSON,
      importJSONData,
      cloudBackup,
      cloudRestore
    };
  }
  global.LinuoOutModule={create};
})(window);


/* ===== 登录模块：账号次数、到期时间与权限统一读取 zhanghao.json ===== */
(() => {
  'use strict';

  const ACCOUNT_URL = global.LINUO_ACCOUNT_URL || (global.FILE_LINK_URL ? String(global.FILE_LINK_URL).replace(/\/+$/, '') + '?action=read&file=shuju/zhanghao.json' : '/data-api/file_link.php?action=read&file=shuju/zhanghao.json');
  const REQUEST_TIMEOUT = 10000;
  const LOGIN_CACHE_KEY = 'linuo_measure_login_cache_v1';
  // 本地备用账号：仅在云端账号文件明确不存在或云端不可用时启用。
  const QIYU_ACCOUNT = 'qiyu';
  const QIYU_PASSWORD = '888418';
  const QIYU_LIMIT = 30;
  // 沿用旧计数键，避免 ceshi 改名为 qiyu 后重置已使用次数。
  const QIYU_COUNT_KEY = 'linuo_ceshi_success_login_count_v1';
  const USAGE_KEY_PREFIX = 'linuo_account_login_count_v1_';
  const PERMISSION_KEYS = [
    'viewAllSites','addSite','addItems','serverLoad','serverUpload',
    'backupToFile','loadFromFile','editQuote','viewAllTabs','editData',
    'deleteSite','deleteItems','showChangeLog','showPermissionManager',
    'manageInvoices'
  ];

  let authenticated = false;
  let busy = false;
  let activeAccountData = null;
  const lockedElements = new Map();
  const loginTemplate = document.getElementById('linuoLoginGateTemplate');
  if (!loginTemplate) throw new Error('登录界面模板未加载');
  const gate = loginTemplate.content.firstElementChild.cloneNode(true);
  document.body.prepend(gate);

  function getLoginDateKey() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function normalizeAccount(value) {
    return String(value || '').trim().toLowerCase();
  }

  function readLoginCache() {
    try {
      const data = JSON.parse(localStorage.getItem(LOGIN_CACHE_KEY) || 'null');
      if (!data || typeof data.account !== 'string' || !data.account.trim() ||
          typeof data.password !== 'string' || !data.password) return null;
      return {
        account: data.account.trim(),
        password: data.password,
        verifiedDate: String(data.verifiedDate || ''),
        profile: data.profile && typeof data.profile === 'object' ? data.profile : null
      };
    } catch (error) { return null; }
  }

  function saveLoginCache(account, password, profile, verifiedDate = getLoginDateKey()) {
    try {
      localStorage.setItem(LOGIN_CACHE_KEY, JSON.stringify({
        account: String(account).trim(),
        password: String(password),
        verifiedDate,
        profile
      }));
      return true;
    } catch (error) {
      console.warn('[立诺登录] 无法保存自动登录信息：', error);
      return false;
    }
  }

  function clearLoginCache() {
    try { localStorage.removeItem(LOGIN_CACHE_KEY); } catch (error) {}
  }

  function usageKey(account) {
    return normalizeAccount(account) === QIYU_ACCOUNT
      ? QIYU_COUNT_KEY
      : USAGE_KEY_PREFIX + encodeURIComponent(normalizeAccount(account));
  }

  function getUsageCount(account) {
    try {
      const raw = localStorage.getItem(usageKey(account));
      if (raw === null || raw === '') return 0;
      const value = Number(raw);
      return Number.isSafeInteger(value) && value >= 0 ? value : null;
    } catch (error) { return null; }
  }

  function saveUsageCount(account, count) {
    try {
      localStorage.setItem(usageKey(account), String(count));
      return true;
    } catch (error) { return false; }
  }

  function parseEndDate(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const match = raw.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
    if (!match) throw new Error(`账号到期日期“${raw}”格式不正确，应为 YYYY.MM.DD`);
    const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
    const test = new Date(y, m - 1, d);
    if (test.getFullYear() !== y || test.getMonth() !== m - 1 || test.getDate() !== d) {
      throw new Error(`账号到期日期“${raw}”不是有效日期`);
    }
    return `${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  }

  function findContainers(data) {
    return [data, data && data.data, data && data.result, data && data.payload]
      .filter(value => value && typeof value === 'object');
  }

  function findAccountRecord(data, account) {
    const key = normalizeAccount(account);
    for (const container of findContainers(data)) {
      const users = container.builtInUsers;
      if (Array.isArray(users)) {
        const found = users.find(user => user && normalizeAccount(user.username) === key);
        if (found) return found;
      } else if (users && typeof users === 'object') {
        const pair = Object.entries(users).find(([name]) => normalizeAccount(name) === key);
        if (pair && pair[1] && typeof pair[1] === 'object') return pair[1];
      }
      if (Array.isArray(container)) {
        const found = container.find(user => user && normalizeAccount(user.username) === key);
        if (found) return found;
      }
    }
    return null;
  }

  function findPermissionConfig(data, account) {
    const key = normalizeAccount(account);
    for (const container of findContainers(data)) {
      const map = container.PERMISSION_CONFIG && container.PERMISSION_CONFIG.userPermissions;
      if (map && typeof map === 'object') {
        const pair = Object.entries(map).find(([name]) => normalizeAccount(name) === key);
        if (pair && pair[1] && typeof pair[1] === 'object') return pair[1];
      }
    }
    return null;
  }

  function safeUserRecord(record, account) {
    const source = record && typeof record === 'object' ? record : {};
    return {
      username: String(source.username || account),
      name: String(source.name || source.username || account),
      companyId: source.companyId || source.companyID || source.company_id || null,
      companyName: source.companyName || source.company_name || '',
      role: source.role || 'user',
      isLocal: !!source.isLocal,
      end: String(source.end || '')
    };
  }

  function accountPartIsDisabled(source) {
    if (!source || typeof source !== 'object') return false;
    const truthy = value => value === true || value === 1 ||
      ['1', 'true', 'yes', 'y'].includes(String(value).trim().toLowerCase());
    const falsey = value => value === false || value === 0 ||
      ['0', 'false', 'no', 'n'].includes(String(value).trim().toLowerCase());
    const disabledKeys = ['disabled', 'isDisabled', 'disable', 'isDisable', 'locked', 'isLocked', 'blocked', 'isBlocked', 'suspended', 'isSuspended', 'deleted', 'isDeleted', 'removed', 'isRemoved'];
    const enabledKeys = ['enabled', 'isEnabled', 'active', 'isActive', 'valid', 'isValid'];
    for (const key of disabledKeys) if (truthy(source[key])) return true;
    for (const key of enabledKeys) if (source[key] !== undefined && falsey(source[key])) return true;
    const state = source.status ?? source.state ?? source.accountStatus ?? source.userStatus;
    if (state !== undefined && state !== null) {
      if (falsey(state)) return true;
      if (/^(disabled|disable|inactive|blocked|locked|deleted|removed|expired|停用|禁用|冻结|已删除|已停用|未启用)$/i.test(String(state).trim())) return true;
    }
    return false;
  }

  function assertAccountEnabled(data, account) {
    const record = findAccountRecord(data, account);
    const permissionConfig = findPermissionConfig(data, account);
    const parts = [
      record,
      record && record.permissions,
      permissionConfig,
      permissionConfig && permissionConfig.permissions
    ];
    if (parts.some(accountPartIsDisabled)) {
      throw new Error(`账号 ${account} 已被禁用或删除，请联系管理员`);
    }
  }

  function buildRemoteProfile(data, account) {
    const record = findAccountRecord(data, account);
    const permissionConfig = findPermissionConfig(data, account);
    if (!record && !permissionConfig) return null;
    const permissionSource = permissionConfig && permissionConfig.permissions && typeof permissionConfig.permissions === 'object'
      ? permissionConfig.permissions : {};
    const permissions = {};
    PERMISSION_KEYS.forEach(key => { permissions[key] = permissionSource[key] === true; });
    permissions.allowedSites = Array.isArray(permissionSource.allowedSites) ? permissionSource.allowedSites.slice() : [];
    permissions.allowedTabs = Array.isArray(permissionSource.allowedTabs) ? permissionSource.allowedTabs.slice() : [];
    const rawLimit = permissionConfig && permissionConfig.maxUsage !== undefined
      ? permissionConfig.maxUsage
      : (record && record.maxUsage !== undefined ? record.maxUsage : 0);
    const maxUsage = Number(rawLimit);
    if (!Number.isFinite(maxUsage) || maxUsage < 0) throw new Error(`账号 ${account} 的 maxUsage 配置不正确`);
    const user = safeUserRecord(record, account);
    const end = String((record && record.end) || (permissionConfig && permissionConfig.end) || '').trim();
    const endKey = parseEndDate(end);
    return {
      authSource: 'cloud',
      username: String(account),
      name: user.name,
      end,
      endKey,
      maxUsage: Math.floor(maxUsage),
      permissions,
      user
    };
  }

  function makeLocalProfile(account) {
    // 已删除 admin 内置账号；仅保留原 ceshi 改名后的 qiyu 本地备用账号。
    if (normalizeAccount(account) !== QIYU_ACCOUNT) return null;
    const permissions = {};
    PERMISSION_KEYS.forEach(key => { permissions[key] = false; });
    permissions.backupToFile = true;
    permissions.allowedSites = [];
    permissions.allowedTabs = [];
    return {
      authSource: 'local',
      username: QIYU_ACCOUNT, name: '测试账号', end: '', endKey: '', maxUsage: QIYU_LIMIT,
      permissions,
      user: { username: QIYU_ACCOUNT, name: '测试账号', companyId: null, companyName: '', role: 'user', isLocal: true, end: '' }
    };
  }

  function refreshProfileUsage(profile) {
    const used = getUsageCount(profile.username);
    if (used === null) throw new Error('无法读取账号使用次数，请检查浏览器存储权限');
    profile.used = used;
    profile.unlimited = Number(profile.maxUsage) === 0;
    profile.remaining = profile.unlimited ? null : Math.max(0, Number(profile.maxUsage) - used);
    return profile;
  }

  function checkProfileDate(profile) {
    const endKey = profile.endKey || parseEndDate(profile.end || '');
    if (endKey && getLoginDateKey() >= endKey) {
      throw new Error(`账号已于 ${profile.end || endKey.replace(/-/g,'.')} 到期，无法登录`);
    }
  }

  function checkProfileQuota(profile) {
    refreshProfileUsage(profile);
    if (Number(profile.maxUsage) > 0 && profile.used >= Number(profile.maxUsage)) {
      throw new Error(`账号可登录次数已用完（${profile.maxUsage} 次）`);
    }
  }

  function consumeLogin(profile) {
    // 0 表示不限次数，不再累计有限次数计数。
    if (normalizeAccount(profile.username) === 'admin' || Number(profile.maxUsage) === 0) {
      return refreshProfileUsage(profile);
    }
    const used = getUsageCount(profile.username);
    if (used === null) throw new Error('无法读取账号使用次数，请检查浏览器存储权限');
    if (!saveUsageCount(profile.username, used + 1)) throw new Error('无法保存账号使用次数，请检查浏览器存储权限');
    return refreshProfileUsage(profile);
  }

  function setStatus(message, type = '') {
    status.textContent = message;
    status.className = 'lg-status' + (type ? ' ' + type : '');
  }

  function lockElement(element) {
    if (!(element instanceof HTMLElement) || element === gate || element.tagName === 'SCRIPT' || lockedElements.has(element)) return;
    lockedElements.set(element, { inert: element.inert, ariaHidden: element.getAttribute('aria-hidden') });
    element.inert = true;
    element.setAttribute('aria-hidden', 'true');
  }

  Array.from(document.body.children).forEach(lockElement);
  const bodyObserver = new MutationObserver(records => {
    for (const record of records) record.addedNodes.forEach(node => lockElement(node));
  });
  bodyObserver.observe(document.body, { childList: true });

  const form = gate.querySelector('#linuoLoginForm');
  const accountInput = gate.querySelector('#linuoLoginAccount');
  const passwordInput = gate.querySelector('#linuoLoginPassword');
  const submitButton = gate.querySelector('#linuoLoginSubmit');
  const status = gate.querySelector('#linuoLoginStatus');
  [accountInput, passwordInput].forEach(input => {
    if (!input) return;
    input.disabled = false;
    input.readOnly = false;
    input.removeAttribute('readonly');
    input.removeAttribute('disabled');
    input.addEventListener('pointerdown', () => input.focus());
    input.addEventListener('click', () => input.focus());
  });

  function credentialMatches(data, account, password) {
    if (!data || typeof data !== 'object') return false;
    const passFields = ['password', 'pass', 'pwd', 'loginPassword'];
    const nameFields = ['username', 'account', 'user', 'userName', 'loginName', 'login', 'uid', 'userId', 'id'];
    const visited = new Set();
    function inspect(value, depth = 0) {
      if (!value || typeof value !== 'object' || depth > 8 || visited.has(value)) return false;
      visited.add(value);
      if (Array.isArray(value)) return value.some(item => inspect(item, depth + 1));
      const nameOk = nameFields.some(key => value[key] !== undefined && String(value[key]).trim() === account);
      const passKey = passFields.find(key => value[key] !== undefined);
      if (nameOk && passKey && String(value[passKey]) === password) return true;
      if (Object.prototype.hasOwnProperty.call(value, account)) {
        const entry = value[account];
        if ((typeof entry === 'string' || typeof entry === 'number') && String(entry) === password) return true;
        if (entry && typeof entry === 'object') {
          const key = passFields.find(k => entry[k] !== undefined);
          if (key && String(entry[key]) === password) return true;
          if (inspect(entry, depth + 1)) return true;
        }
      }
      return Object.values(value).some(item => inspect(item, depth + 1));
    }
    return inspect(data);
  }

  async function fetchAccountData() {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    let response;
    try {
      try {
        response = await fetch(ACCOUNT_URL, {
          method: 'GET', cache: 'no-store',
          headers: { 'Accept': 'application/json' }, signal: controller.signal
        });
      } catch (error) {
        // 网络断开、跨域网络异常或请求超时：允许进入本地备用账号判断。
        const networkError = new Error(error && error.message ? error.message : '账号服务器连接失败');
        networkError.name = error && error.name ? error.name : 'NetworkError';
        networkError.accountServiceUnavailable = true;
        throw networkError;
      }

      if (response.status === 404) {
        const error = new Error('云端账号文件 zhanghao.json 不存在');
        error.accountFileMissing = true;
        throw error;
      }
      if (response.status === 403 || response.status === 408 || response.status === 429 || response.status >= 500) {
        const detail = await response.text().catch(() => '');
        const error = new Error(`云端账号服务暂不可用（HTTP ${response.status}）${detail ? '：' + detail.slice(0, 180) : ''}`);
        error.accountServiceUnavailable = true;
        throw error;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`账号服务器响应异常（${response.status}）${detail ? '：' + detail.slice(0, 180) : ''}`);
      }

      const data = await response.json();
      if (!data || typeof data !== 'object') throw new Error('账号文件内容格式不正确');

      // 兼容接口以 HTTP 200 返回“文件不存在”的明确 JSON 提示。
      const missingText = [data.message, data.msg, data.error, data.reason]
        .filter(value => value !== undefined && value !== null)
        .join(' ');
      const missingCode = String(data.code ?? data.status ?? '').trim();
      if (missingCode === '404' || /文件不存在|文件未找到|账号文件不存在|not found|no such file|does not exist/i.test(missingText)) {
        const error = new Error('云端账号文件 zhanghao.json 不存在');
        error.accountFileMissing = true;
        throw error;
      }

      activeAccountData = data;
      return data;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  async function authenticateAndConsume(account, password) {
    const key = normalizeAccount(account);
    let profile = null;
    let data = null;
    let useLocalFallback = false;

    try {
      // 每次需要验证时都先读取云端。只有明确缺文件或云端不可用，才允许本地备用账号参与验证。
      data = await fetchAccountData();
    } catch (error) {
      if (error && (error.accountFileMissing || error.accountServiceUnavailable)) {
        useLocalFallback = true;
        console.warn('[立诺登录] 云端账号不可用，检查本地备用账号：', error.message);
      } else {
        throw error;
      }
    }

    if (useLocalFallback) {
      profile = makeLocalProfile(key);
      if (!profile || password !== QIYU_PASSWORD) return null;
    } else {
      // 云端文件只要存在，就必须完全按云端账号、密码、状态和权限验证，不得降级到内置账号。
      if (!credentialMatches(data, account, password)) return null;
      assertAccountEnabled(data, account);
      profile = buildRemoteProfile(data, account);
      if (!profile) throw new Error('账号未在 zhanghao.json 的 builtInUsers 或 userPermissions 中配置');
    }

    checkProfileDate(profile);
    checkProfileQuota(profile);
    return consumeLogin(profile);
  }

  function unlock(account, profile) {
    authenticated = true;
    busy = false;
    bodyObserver.disconnect();
    lockedElements.forEach((previous, element) => {
      element.inert = previous.inert;
      if (previous.ariaHidden === null) element.removeAttribute('aria-hidden');
      else element.setAttribute('aria-hidden', previous.ariaHidden);
    });
    lockedElements.clear();
    document.body.classList.remove('linuo-login-open');
    window.currentMeasureAccount = account;
    window.currentMeasureProfile = refreshProfileUsage(profile);
    window.currentMeasurePermissions = Object.assign({}, profile.permissions || {});
    window.currentMeasureUser = Object.assign({}, profile.user || { username: account, name: account });
    try {
      sessionStorage.setItem('loginUsername', account);
      if (window.currentMeasureUser.companyId) sessionStorage.setItem('companyId', window.currentMeasureUser.companyId);
      else sessionStorage.removeItem('companyId');
    } catch (error) {}
    window.LinuoAccount = {
      getPermissions: () => Object.assign({}, window.currentMeasurePermissions || {}),
      hasPermission: key => !!(window.currentMeasurePermissions && window.currentMeasurePermissions[key] === true),
      getStatus: () => {
        const p = window.currentMeasureProfile;
        if (!p) return null;
        const used = getUsageCount(p.username);
        const max = Number(p.maxUsage) || 0;
        return Object.assign({}, p, {
          used: used === null ? Number(p.used) || 0 : used,
          unlimited: max === 0,
          remaining: max === 0 ? null : Math.max(0, max - (used === null ? Number(p.used) || 0 : used))
        });
      }
    };
    window.dispatchEvent(new CustomEvent('linuo:login', { detail: { account, profile: window.currentMeasureProfile } }));
    gate.classList.add('lg-leaving');
    window.setTimeout(() => gate.remove(), 260);
  }

  async function verifySavedLogin(account, password) {
    return await authenticateAndConsume(account, password);
  }

  async function tryAutoLogin(savedLogin) {
    if (!savedLogin) return;
    busy = true;
    try {
      const today = getLoginDateKey();
      let profile = savedLogin.profile;
      const savedAccountKey = normalizeAccount(savedLogin.account);
      const isLegacyLocalAccount = profile && (
        (profile.authSource === 'local' && savedAccountKey !== QIYU_ACCOUNT) ||
        (!profile.authSource && profile.user && profile.user.isLocal === true && ['admin', 'ceshi'].includes(savedAccountKey))
      );
      if (isLegacyLocalAccount) {
        throw new Error('旧内置账号已取消，请使用云端账号或 qiyu 备用账号重新登录');
      }
      if (savedLogin.verifiedDate !== today || !profile || !profile.permissions || !profile.user) {
        profile = await verifySavedLogin(savedLogin.account, savedLogin.password);
        if (!profile) throw new Error('保存的账号已失效或密码已修改，请重新登录');
        saveLoginCache(savedLogin.account, savedLogin.password, profile, today);
      } else {
        // 当天自动进入不重复扣次数，但仍然检查账号到期日期。
        checkProfileDate(profile);
        refreshProfileUsage(profile);
      }
      unlock(savedLogin.account, profile);
    } catch (error) {
      console.error('[立诺登录] 自动登录检查失败：', error);
      clearLoginCache();
      busy = false;
      gate.style.visibility = 'visible';
      submitButton.disabled = false;
      submitButton.textContent = '登录并开始使用';
      accountInput.value = savedLogin.account;
      const message = error && error.name === 'AbortError'
        ? '自动登录检查超时，请检查网络后手动登录'
        : (error.message || '自动登录检查失败，请输入账号和密码重新登录');
      setStatus(message, 'error');
      accountInput.focus({ preventScroll: true });
    }
  }

  const savedLogin = readLoginCache();
  if (savedLogin) gate.style.visibility = 'hidden';
  document.body.classList.add('linuo-login-open');

  const handleLoginSubmit = async event => {
    event.preventDefault();
    if (busy || authenticated) return;
    const account = accountInput.value.trim();
    const password = passwordInput.value;
    if (!account || !password) {
      setStatus('请输入账号和密码', 'error');
      (!account ? accountInput : passwordInput).focus();
      return;
    }
    busy = true;
    submitButton.disabled = true;
    submitButton.textContent = '正在验证账号…';
    setStatus('正在优先读取云端账号；仅云端文件不存在或服务不可用时检查 qiyu 本地备用账号');
    try {
      const profile = await authenticateAndConsume(account, password);
      if (!profile) {
        clearLoginCache();
        setStatus(normalizeAccount(account) === QIYU_ACCOUNT ? '账号或密码不正确，或当前云端账号文件已存在' : '账号不存在或密码不正确，请核对后重试', 'error');
        busy = false;
        submitButton.disabled = false;
        submitButton.textContent = '登录并开始使用';
        accountInput.focus();
        accountInput.select();
        return;
      }
      const today = getLoginDateKey();
      if (!saveLoginCache(account, password, profile, today)) {
        setStatus('登录信息无法保存到本机，请检查浏览器存储权限', 'error');
        busy = false;
        submitButton.disabled = false;
        submitButton.textContent = '重新验证';
        return;
      }
      const usageText = Number(profile.maxUsage) === 0
        ? '不限次数'
        : `剩余 ${Math.max(0, Number(profile.maxUsage) - Number(profile.used || 0))} 次`;
      setStatus(`验证通过（${usageText}），正在进入量房工具`, 'success');
      submitButton.textContent = '登录成功';
      window.setTimeout(() => unlock(account, profile), 300);
    } catch (error) {
      console.error('[立诺登录] 账号校验失败：', error);
      const message = error && error.name === 'AbortError'
        ? '连接账号服务器超时，请检查网络后重试'
        : (error.message || '账号校验失败，请稍后重试');
      setStatus(message, 'error');
      busy = false;
      submitButton.disabled = false;
      submitButton.textContent = '重新验证';
    }
  };

  submitButton.addEventListener('click', event => {
    event.preventDefault();
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else handleLoginSubmit({ preventDefault() {} });
  });
  form.addEventListener('submit', handleLoginSubmit);

  window.addEventListener('pageshow', () => {
    if (!authenticated && !savedLogin) accountInput.focus({ preventScroll: true });
  }, { once: true });
  if (savedLogin) {
    accountInput.value = savedLogin.account;
    document.addEventListener('DOMContentLoaded', () => tryAutoLogin(savedLogin), { once: true });
  } else {
    window.setTimeout(() => accountInput.focus({ preventScroll: true }), 80);
  }
})();


/* ===== 旧机器码授权兼容接口：次数与到期控制已统一改由账号文件管理 ===== */
(() => {
  'use strict';
  window.LinuoLicense = {
    getStatus: () => ({ activated: true, remaining: 0, launches: 0, version: 'V0.47' }),
    init: () => Promise.resolve({ activated: true, remaining: 0, version: 'V0.47' }),
    showActivation: () => {
      if (window.LinuoDialog && typeof window.LinuoDialog.show === 'function') {
        window.LinuoDialog.show('账号权限', '软件已改为读取 zhanghao.json 中的登录次数、到期日期与功能权限，不再使用机器码授权。', [{ label: '知道了', value: true, primary: true }]);
      }
    }
  };
})();
