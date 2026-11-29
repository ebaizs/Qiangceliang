/* 立诺量房公共基础函数：集中管理参数与通用计算，供 app.js、scribe.js 等模块复用。 */
(function(global){
  'use strict';

  // ==================== 统一参数区：后续调整范围、尺寸和时间优先修改这里 ====================
  const CONFIG = {
    WALL: {
      DEFAULT_THICKNESS: 220,       // 默认墙厚（毫米）
      DEFAULT_HEIGHT: 2700,         // 默认层高（毫米）
      MIN_TAIL_LENGTH: 20,          // 自动清理短墙尾的最小长度（毫米）
      CLOSED_CONNECTION: 20         // 门洞端点接入墙线的判断范围（毫米）
    },
    DOOR: {
      DEFAULT_WIDTH: 900,           // 默认入户门宽（毫米）
      DEFAULT_HEIGHT: 2100,         // 默认入户门高（毫米）
      MIN_SIZE: 100                 // 门宽、门高允许的最小值（毫米）
    },
    SNAP: {
      MEASURE: 200,                 // 测量工具捕捉范围（毫米）
      WALL_ANCHOR: 600,             // 墙体起点捕捉范围（毫米）
      ENDPOINT: 20,                 // 墙体端点捕捉范围（毫米）
      ROOM_PIXELS: 22,              // 房间工具捕捉范围（屏幕像素）
      AXIS_PIXELS: 26,              // 水平/垂直投影捕捉范围（屏幕像素）
      PARALLEL_ANGLE: 8,            // 平行端点判断角度（度）
      PERPENDICULAR_ANGLE: 12,      // 垂直交点判断角度（度）
      CLOSE_POINT: 2.5,             // 排除自身起点的距离（毫米）
      UNIQUE_POINT: 1               // 点位去重距离（毫米）
    },
    VIEW: {
      COMPONENT_AUTO_ZOOM: 1.2,       // 添加构件时以构件为中心的放大倍数
	  INITIAL_CANVAS_SIZE: 15000,        // 刷新后初始画布基准尺寸（毫米，默认15米）
      LARGE_CANVAS_LIMIT: 10000,    // 超过此跨度启用端点自动适配（毫米）
      ENDPOINT_RANGE: 8000,         // 单端点附近自动显示范围（毫米）
      ROOM_CANVAS_SIZE: 10000,      // 从房间开始时的初始工作区域（毫米）
      START_ZOOM: 6,                // 新建空白图纸时的初始放大倍数
      START_MIN_SCALE: 0.006,       // 新建图纸的最小显示比例
      START_MAX_SCALE: 0.48         // 新建图纸的最大显示比例
    },
    GEOMETRY: {
      ARC_SAMPLE_STEPS: 24,         // 弧线长度计算的采样段数
      ARC_DRAW_STEPS: 48,           // 弧线绘制细分基准
      WALL_EPSILON: 0.004,          // 墙体端点计算微小偏移系数
      DXF_DASH: 55,                 // DXF 虚线长度
      DXF_GAP: 35                   // DXF 虚线间隔
    },
    INTERACTION: {
      CLICK_MOVE_PIXELS: 8,         // 点击与拖动的区分距离（屏幕像素）
      MEASURE_HIT_PIXELS: 12,       // 测量线点击命中范围（屏幕像素）
      CORNER_CACHE_MS: 500,         // 墙角缓存有效时间（毫秒）
      EDGE_BACK_RESET_MS: 8000,    // 边缘返回手势计数重置时间（毫秒）
      LONG_PRESS_MS: 500,          // 长按触发时间（毫秒）
      HIT_ITEM_PIXELS: 22,         // 构件点击命中范围（屏幕像素）
      HANDLE_PIXELS: 22            // 控制点点击命中范围（屏幕像素）
    },
    ITEM: {
      COLUMN_SIZE: 300,             // 柱默认边长（毫米）
      CHIMNEY_SIZE: 500,            // 烟道默认边长（毫米）
      DRAIN_SIZE: 110,              // 马桶/立管/地面下水默认尺寸（毫米）
      FLOOR_DRAIN_SIZE: 75,         // 地漏默认尺寸（毫米）
      POWER_BOX_HEIGHT: 300,        // 强弱电箱默认高度（毫米）
      BAY_DEPTH: 600,               // 飘窗默认进深（毫米）
      MIN_MARGIN: 600,              // 构件净距显示的最小参考范围（毫米）
      OCT_WALL_DEPTH: 900           // 八角斜墙默认深度（毫米）
    },
    BLUETOOTH: {
      SERVICE_UUID: '0000ff10-0000-1000-8000-00805f9b34fb', // 激光测距仪服务 UUID
      CHARACTERISTIC_UUID: '0000ff12-0000-1000-8000-00805f9b34fb' // 激光测距仪特征 UUID
    },
    UNIT: {
      ROUND_STEP: 5                 // 长度输入按此毫米步长取整
    }
  };

  // 冻结配置，避免业务模块意外修改统一参数。
  function deepFreeze(value){
    if(value && typeof value==='object' && !Object.isFrozen(value)){
      Object.freeze(value);
      Object.keys(value).forEach(key=>deepFreeze(value[key]));
    }
    return value;
  }
  deepFreeze(CONFIG);

  // ==================== 通用数值与几何函数 ====================
  const clamp=(value,min,max)=>Math.min(max,Math.max(min,Number(value)||0)); // 限制数值范围
  const toNumber=(value,fallback=0)=>{const n=Number(value);return Number.isFinite(n)?n:fallback;}; // 安全转换数字
  const distance=(a,b)=>Math.hypot(toNumber(a?.x)-toNumber(b?.x),toNumber(a?.y)-toNumber(b?.y)); // 两点距离
  const lerp=(a,b,t)=>a+(b-a)*t; // 一维线性插值
  const lerpPoint=(a,b,t)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)}); // 两点之间插值
  const quadraticBezier=(a,c,b,t)=>{const u=1-t;return {x:u*u*a.x+2*u*t*c.x+t*t*b.x,y:u*u*a.y+2*u*t*c.y+t*t*b.y};}; // 二次贝塞尔曲线取点
  const projectPointToSegment=(p,a,b)=>{
    const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
    const t=len2?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/len2,0,1):0;
    return {x:a.x+dx*t,y:a.y+dy*t,t};
  }; // 点投影到线段并返回投影比例
  const distanceToSegment=(p,a,b)=>{const q=projectPointToSegment(p,a,b);return distance(p,q);}; // 点到线段距离
  const normalizeAngle=angle=>{let a=Number(angle)||0;while(a>Math.PI)a-=Math.PI*2;while(a<-Math.PI)a+=Math.PI*2;return a;}; // 角度归一化到 -180°至180°
  const radians=degrees=>Number(degrees||0)*Math.PI/180; // 角度转弧度
  const degrees=radiansValue=>Number(radiansValue||0)*180/Math.PI; // 弧度转角度
  const worldToScreen=(point,origin,scale)=>({x:origin.x+point.x*scale,y:origin.y-point.y*scale}); // 世界坐标转屏幕坐标
  const screenToWorld=(point,origin,scale)=>({x:(point.x-origin.x)/scale,y:(origin.y-point.y)/scale}); // 屏幕坐标转世界坐标
  const snapToStep=(value,step=1)=>{const n=Number(value),s=Number(step);return Number.isFinite(n)&&s>0?Math.round(n/s)*s:value;}; // 按指定步长取整，非法输入原样返回
  const nearlyEqual=(a,b,epsilon=1e-8)=>Math.abs(Number(a)-Number(b))<=epsilon; // 浮点数近似相等
  const uniquePoints=(points,tolerance=1)=>{const out=[];(points||[]).forEach(p=>{if(p&&!out.some(q=>distance(p,q)<tolerance))out.push(p);});return out;}; // 按距离去重点位

  // ==================== 通用文本、数据与本地存储函数 ====================
  const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const deepClone=value=>{
    if(typeof structuredClone==='function'){try{return structuredClone(value)}catch(_){}}
    return value==null?value:JSON.parse(JSON.stringify(value));
  };
  const getStorage=(key,fallback='')=>{
    try{const value=global.localStorage.getItem(key);return value===null?fallback:value}catch(_){return fallback}
  };
  const setStorage=(key,value)=>{
    try{global.localStorage.setItem(key,String(value));return true}catch(_){return false}
  };
  const removeStorage=key=>{try{global.localStorage.removeItem(key);return true}catch(_){return false}};
  const getConfig=(path,fallback)=>{
    const value=String(path||'').split('.').reduce((obj,key)=>obj&&obj[key],CONFIG);
    return value===undefined?fallback:value;
  };

  global.LinuoBase=Object.freeze({
    CONFIG,getConfig,clamp,toNumber,distance,lerp,lerpPoint,quadraticBezier,
    projectPointToSegment,distanceToSegment,normalizeAngle,radians,degrees,snapToStep,
    worldToScreen,screenToWorld,nearlyEqual,uniquePoints,
    escapeHTML,deepClone,getStorage,setStorage,removeStorage
  });
})(window);
