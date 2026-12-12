const REFRESH = 60_000;
const OTHER = '海域・その他';   // 「どの国にも当てはまらない」を表す内部用の名前（表示は言語ごとに T.other）

/* ---------- 表示言語（<html lang> で切り替え） ---------- */
const LANG = (document.documentElement.lang||'ja').toLowerCase().startsWith('en') ? 'en' : 'ja';
const BASE_TITLE = document.title;
const T = {
  ja:{ other:'海域・その他', unknown:'場所不明', depth:'深さ', tsunami:'USGS津波フラグ', tsunamiNote:'津波の発生を示すものではありません', more:'詳しく', details:'USGS 詳細',
       ago:(n,u)=>n+({m:'分前',h:'時間前',d:'日前'})[u], plate:n=>n+'プレート', plateSep:' ／ ',
       attrData:'データ: USGS / 国境: Natural Earth', attrPlate:'プレート境界: Bird (2003) PB2002',
       north:'北極点', south:'南極点', axis:n=>n+'（自転軸）', close:'閉じる', spin:'自転', plates:'プレート', sound:'通知音',
       loading3d:'3D地球を読み込み中…', fail3d:'3D表示を読み込めませんでした。ネット接続を確認してください。',
       updating:'更新中…', updated:t=>`最終更新 ${t}・60秒ごとに自動更新`,
       failData:'データを取得できませんでした。ネット接続を確認して「更新」を押してください。',
       none:'該当する地震はありません。期間を広げるか、絞り込みを解除してください。',
       noCountry:q=>`一致する国はありません。Enterで「${q}」を含む地名を検索します`, all:'すべての国・地域', count:n=>n+'件',
       sep:'・', paren:t=>`（${t}）` },
  en:{ other:'Ocean / other', unknown:'Unknown location', depth:'Depth', tsunami:'USGS tsunami flag', tsunamiNote:'does not mean a tsunami occurred', more:'Learn more', details:'USGS event page',
       ago:(n,u)=>n+({m:' min',h:' h',d:' d'})[u]+' ago', plate:n=>n+' Plate', plateSep:' / ',
       attrData:'Data: USGS / Borders: Natural Earth', attrPlate:'Plate boundaries: Bird (2003) PB2002',
       north:'North Pole', south:'South Pole', axis:n=>n+' (rotation axis)', close:'Close', spin:'Rotate', plates:'Plates', sound:'Sound',
       loading3d:'Loading 3D globe…', fail3d:'Could not load the 3D globe. Check your connection.',
       updating:'Updating…', updated:t=>`Updated ${t} · refreshes every 60 s`,
       failData:'Could not load earthquake data. Check your connection, then press Refresh.',
       none:'No earthquakes match. Choose a longer period or clear the filter.',
       noCountry:q=>`No matching country. Press Enter to search places containing “${q}”`, all:'All countries and regions', count:n=>String(n),
       sep:' · ', paren:t=>` (${t})` }
}[LANG];
const $ = id => document.getElementById(id);
// 外部データを画面に出す前の安全対策：HTMLとして解釈される文字を無害化し、リンクはUSGSの https だけ許可する
const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^https:\/\/earthquake\.usgs\.gov\//.test(String(u)) ? esc(u) : 'https://earthquake.usgs.gov/earthquakes/map/';

/* ---------- 地図 ---------- */
const map = L.map('map',{worldCopyJump:true,minZoom:2,scrollWheelZoom:false,zoomSnap:0}).setView([20,140],2);
// 地図を動かし終えたときの位置の補正
//  ・左右：世界1周ぶん動いたら元の位置に戻す（地図は繰り返しなので見た目は変わらず、震源がいつも見える）
//  ・上下：地図のない場所まで行きすぎたら、地図の端まで戻す
let fixing=false;
map.on('moveend',()=>{
  if(fixing) return;
  const c=map.getCenter(), z=map.getZoom(), h=map.getSize().y;
  const top=map.project([85.06,0],z).y, bot=map.project([-85.06,0],z).y, p=map.project(c,z);
  const y = bot-top<=h ? (top+bot)/2 : Math.max(top+h/2,Math.min(bot-h/2,p.y));
  const lat=map.unproject([p.x,y],z).lat, lng=map.wrapLatLng(c).lng;
  if(Math.abs(lat-c.lat)<1e-6 && Math.abs(lng-c.lng)<1e-6) return;
  fixing=true; map.setView([lat,lng],z,{animate:false}); fixing=false;
});

// タッチパッド操作：2本指でなぞる → 地図を動かす / ピンチ（または Ctrl+ホイール）→ 拡大・縮小
map.getContainer().addEventListener('wheel',e=>{
  e.preventDefault();
  const unit = e.deltaMode===1 ? 16 : e.deltaMode===2 ? 400 : 1;   // 行・ページ単位をピクセルに換算
  if(e.ctrlKey){
    const z = map.getZoom() - e.deltaY*unit*0.01;
    map.setZoomAround(map.mouseEventToContainerPoint(e), Math.max(map.getMinZoom(),Math.min(map.getMaxZoom(),z)), {animate:false});
  }else{
    map.panBy([e.deltaX*unit, e.deltaY*unit], {animate:false});
  }
},{passive:false});
map.attributionControl.addAttribution(T.attrData);
const tiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',{
  attribution:'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',maxZoom:16}).addTo(map);
map.createPane('fallback').style.zIndex = 150;
const layer = L.layerGroup().addTo(map);

/* ---------- 国名の日本語表記 ---------- */
const JA = {
 'Japan':'日本','China':'中国','Taiwan':'台湾','South Korea':'韓国','North Korea':'北朝鮮','Mongolia':'モンゴル','Russia':'ロシア',
 'Philippines':'フィリピン','Indonesia':'インドネシア','Malaysia':'マレーシア','Thailand':'タイ','Vietnam':'ベトナム','Myanmar':'ミャンマー',
 'Timor-Leste':'東ティモール','Papua New Guinea':'パプアニューギニア','Solomon Is.':'ソロモン諸島','Vanuatu':'バヌアツ','Fiji':'フィジー',
 'Tonga':'トンガ','Samoa':'サモア','New Zealand':'ニュージーランド','Australia':'オーストラリア','New Caledonia':'ニューカレドニア',
 'India':'インド','Nepal':'ネパール','Bhutan':'ブータン','Bangladesh':'バングラデシュ','Pakistan':'パキスタン','Afghanistan':'アフガニスタン',
 'Tajikistan':'タジキスタン','Kyrgyzstan':'キルギス','Kazakhstan':'カザフスタン','Uzbekistan':'ウズベキスタン','Turkmenistan':'トルクメニスタン',
 'Iran':'イラン','Iraq':'イラク','Turkey':'トルコ','Syria':'シリア','Israel':'イスラエル','Jordan':'ヨルダン','Saudi Arabia':'サウジアラビア',
 'Yemen':'イエメン','Oman':'オマーン','Cyprus':'キプロス','Greece':'ギリシャ','Italy':'イタリア','Albania':'アルバニア','Croatia':'クロアチア',
 'Romania':'ルーマニア','Bulgaria':'ブルガリア','Spain':'スペイン','Portugal':'ポルトガル','France':'フランス','Germany':'ドイツ',
 'United Kingdom':'イギリス','Iceland':'アイスランド','Norway':'ノルウェー','Algeria':'アルジェリア','Morocco':'モロッコ','Egypt':'エジプト',
 'Ethiopia':'エチオピア','Kenya':'ケニア','Tanzania':'タンザニア','Dem. Rep. Congo':'コンゴ民主共和国','Djibouti':'ジブチ','Eritrea':'エリトリア',
 'United States of America':'アメリカ合衆国','Canada':'カナダ','Mexico':'メキシコ','Guatemala':'グアテマラ','El Salvador':'エルサルバドル',
 'Honduras':'ホンジュラス','Nicaragua':'ニカラグア','Costa Rica':'コスタリカ','Panama':'パナマ','Cuba':'キューバ','Jamaica':'ジャマイカ',
 'Haiti':'ハイチ','Dominican Rep.':'ドミニカ共和国','Puerto Rico':'プエルトリコ','Colombia':'コロンビア','Venezuela':'ベネズエラ',
 'Ecuador':'エクアドル','Peru':'ペルー','Bolivia':'ボリビア','Chile':'チリ','Argentina':'アルゼンチン','Brazil':'ブラジル',
 'Guam':'グアム','N. Mariana Is.':'北マリアナ諸島','Micronesia':'ミクロネシア','Antarctica':'南極',[OTHER]:OTHER
};
// USGSの地名表記 → 国名の名寄せ
const US_STATES = ['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','Florida','Georgia','Hawaii','Idaho',
 'Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri',
 'Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon',
 'Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia',
 'Wisconsin','Wyoming','CA','NV','AK','HI'];
const ALIAS = {'Solomon Islands':'Solomon Is.','Dominican Republic':'Dominican Rep.','Türkiye':'Turkey','MX':'Mexico','B.C.':'Mexico',
 'Northern Mariana Islands':'N. Mariana Is.','Democratic Republic of the Congo':'Dem. Rep. Congo','Congo':'Dem. Rep. Congo',
 'East Timor':'Timor-Leste','Burma':'Myanmar','United States':'United States of America','U.S.':'United States of America'};
US_STATES.forEach(s=>ALIAS[s]='United States of America');
// 国境データの省略形の国名（例: Dominican Rep.）を、英語版では正式な形にして表示する
const EN_NAME = {'Dem. Rep. Congo':'DR Congo','Central African Rep.':'Central African Republic','Dominican Rep.':'Dominican Republic',
 'N. Mariana Is.':'Northern Mariana Islands','Bosnia and Herz.':'Bosnia and Herzegovina','Fr. Polynesia':'French Polynesia',
 'S. Sudan':'South Sudan','Eq. Guinea':'Equatorial Guinea','W. Sahara':'Western Sahara','N. Cyprus':'Northern Cyprus',
 'S. Geo. and the Is.':'South Georgia and the South Sandwich Islands','Fr. S. Antarctic Lands':'French Southern and Antarctic Lands',
 'Heard I. and McDonald Is.':'Heard Island and McDonald Islands','Br. Indian Ocean Ter.':'British Indian Ocean Territory',
 'St. Vin. and Gren.':'Saint Vincent and the Grenadines','Antigua and Barb.':'Antigua and Barbuda','St. Kitts and Nevis':'Saint Kitts and Nevis',
 'U.S. Virgin Is.':'U.S. Virgin Islands','United States of America':'United States'};
const enName = n => EN_NAME[n] || n.replace(/ Is\.$/,' Islands');
const label = en => en===OTHER ? T.other : LANG==='en' ? enName(en) : JA[en] ? `${JA[en]} (${en})` : en;

/* ---------- 国境データ（国の判定用・地図画像が読めないときの予備表示） ---------- */
let countries = null;   // [{name, bbox, polys}]
const borders = fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json').then(r=>r.json()).then(topo=>{
  const geo = topojson.feature(topo, topo.objects.countries);
  countries = geo.features.filter(f=>f.geometry).map(f=>{
    const polys = f.geometry.type==='Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let b=[180,90,-180,-90];
    polys.forEach(p=>p[0].forEach(([x,y])=>{b=[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)]}));
    return {name:f.properties.name,bbox:b,polys};
  });
  return geo;
}).catch(()=>null);

let tileErr=0, fallbackDrawn=false;
tiles.on('tileerror',async()=>{
  if(++tileErr<=8 || fallbackDrawn) return;
  fallbackDrawn=true; map.removeLayer(tiles);
  const geo = await borders;
  if(geo) L.geoJSON(geo,{pane:'fallback',interactive:false,style:{color:'#3a4a57',weight:.8,fillColor:'#1d2730',fillOpacity:1}}).addTo(map);
});

function inRing(x,y,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [xi,yi]=ring[i],[xj,yj]=ring[j];
    if((yi>y)!==(yj>y) && x<(xj-xi)*(y-yi)/(yj-yi)+xi) inside=!inside;
  }
  return inside;
}
function countryByPoint(lon,lat){
  if(!countries) return null;
  for(const c of countries){
    const b=c.bbox; if(lon<b[0]||lon>b[2]||lat<b[1]||lat>b[3]) continue;
    for(const p of c.polys) if(inRing(lon,lat,p[0]) && !p.slice(1).some(h=>inRing(lon,lat,h))) return c.name;
  }
  return null;
}
function countryByPlace(place){
  if(!place) return null;
  const tail = place.split(',').pop().trim();
  if(place.includes(',')) return ALIAS[tail] || tail;
  // 「Fiji region」「south of the Fiji Islands」などカンマのない地名
  const names = Object.keys(JA).concat(Object.keys(ALIAS)).filter(n=>n.length>3);
  const hit = names.find(n=>place.includes(n));
  return hit ? (ALIAS[hit]||hit) : null;
}
const countryOf = f => {
  const [lon,lat]=f.geometry.coordinates;
  return countryByPoint(lon,lat) || countryByPlace(f.properties.place) || OTHER;
};

/* ---------- 表示 ---------- */
const color = m => m>=7?'#e5484d':m>=5?'#f08a3c':m>=3?'#e8c547':'#6cc28a';
const radius = m => Math.max(3, Math.pow(1.7, m||0));
// 日本語版は日本時間、英語版は閲覧者のパソコンの時刻（時差の略号つき）で表示する
const fmt = t => LANG==='en'
  ? new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZoneName:'short'})
  : new Date(t).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' JST';
const ago = t => {const s=(Date.now()-t)/1000; return s<3600?T.ago(Math.max(1,Math.round(s/60)),'m'):s<86400?T.ago(Math.round(s/3600),'h'):T.ago(Math.round(s/86400),'d')};
const nearJapan = ([lon,lat]) => lat>20&&lat<50&&lon>120&&lon<155;

// 地震の詳細（2Dのポップアップと3Dのカードで共用）
function quakeInfo(f){
  const p=f.properties,[, ,depth]=f.geometry.coordinates,m=p.mag??0;
  const d=document.createElement('div');
  d.innerHTML=`<b>M${m.toFixed(1)}</b> <span class="pl"></span><br><span class="ct"></span><br>${fmt(p.time)}${T.paren(ago(p.time))}<br>${T.depth} ${depth.toFixed(1)} km`+
    // USGSの津波フラグは「津波の可能性がある海域の大きな地震」の目印で、津波の発生を意味しない。誤解されないよう説明を添える
    (p.tsunami?`<br><span class="tsu">${T.tsunami}${T.sep}${T.tsunamiNote}${T.paren(`<a href="guide.html#tsunami-flag">${T.more}</a>`)}</span>`:'')+`<br><a href="${safeUrl(p.url)}" target="_blank" rel="noopener noreferrer">${T.details}</a>`;
  d.querySelector('.pl').textContent=p.place||T.unknown;
  d.querySelector('.ct').textContent=label(f.country);
  return d;
}

/* ---------- プレート境界（Bird 2003 / PB2002） ---------- */
const PLATE_JA = {AF:'アフリカ',AN:'南極',SO:'ソマリア',IN:'インド',AU:'オーストラリア',EU:'ユーラシア',NA:'北米',SA:'南米',NZ:'ナスカ',
 PA:'太平洋',AR:'アラビア',SU:'スンダ',TI:'ティモール',KE:'ケルマデック',TO:'トンガ',NI:'ニウアフォオウ',WL:'ウッドラーク',MO:'マオケ',
 SB:'南ビスマルク',SS:'ソロモン海',NB:'北ビスマルク',NH:'ニューヘブリディーズ',CA:'カリブ',CO:'ココス',OK:'オホーツク',JF:'ファンデフカ',
 AP:'アルティプラノ',ND:'北アンデス',ON:'沖縄',PS:'フィリピン海',AM:'アムール',CL:'カロリン',MA:'マリアナ',FT:'フツナ',SC:'スコシア',
 SL:'シェトランド',AS:'エーゲ海',AT:'アナトリア',YA:'揚子',BU:'ビルマ',RI:'リベラ',BH:'バーズヘッド',MS:'モルッカ海',BS:'バンダ海',
 MN:'マヌス',CR:'コンウェイリーフ',BR:'バルモラルリーフ',EA:'イースター',JZ:'ファンフェルナンデス',GP:'ガラパゴス',SW:'サンドウィッチ',PM:'パナマ'};
const PLATE_EN = {AF:'African',AN:'Antarctic',SO:'Somali',IN:'Indian',AU:'Australian',EU:'Eurasian',NA:'North American',SA:'South American',
 NZ:'Nazca',PA:'Pacific',AR:'Arabian',SU:'Sunda',TI:'Timor',KE:'Kermadec',TO:'Tonga',NI:"Niuafo'ou",WL:'Woodlark',MO:'Maoke',
 SB:'South Bismarck',SS:'Solomon Sea',NB:'North Bismarck',NH:'New Hebrides',CA:'Caribbean',CO:'Cocos',OK:'Okhotsk',JF:'Juan de Fuca',
 AP:'Altiplano',ND:'North Andes',ON:'Okinawa',PS:'Philippine Sea',AM:'Amur',CL:'Caroline',MA:'Mariana',FT:'Futuna',SC:'Scotia',
 SL:'Shetland',AS:'Aegean Sea',AT:'Anatolia',YA:'Yangtze',BU:'Burma',RI:'Rivera',BH:'Birds Head',MS:'Molucca Sea',BS:'Banda Sea',
 MN:'Manus',CR:'Conway Reef',BR:'Balmoral Reef',EA:'Easter',JZ:'Juan Fernandez',GP:'Galapagos',SW:'Sandwich',PM:'Panama'};
const PLATE = LANG==='en' ? PLATE_EN : PLATE_JA;
const plateName = c => T.plate(PLATE[c]||c);
const plateTip = (a,b) => esc(plateName(a))+T.plateSep+esc(plateName(b));
// 主要プレートの名前ラベルの位置 [緯度, 経度]（日付変更線をまたいでも表示されるよう ±360° にも配置）
const PLATE_LABELS = [['PA',5,-150],['NA',50,-100],['SA',-15,-50],['EU',55,60],['AF',5,20],['IN',-5,75],['AU',-28,125],
 ['AN',-72,0],['NZ',-20,-90],['PS',20,135],['OK',52,150],['AM',42,120],['AR',22,45],['CO',8,-95],['CA',15,-75],['SO',-15,50],['SC',-58,-45]];
map.createPane('plates').style.zIndex = 350;   // 地図画像より上、地震の円より下
const plateLayer = L.layerGroup().addTo(map);
fetch('https://cdn.jsdelivr.net/gh/fraxen/tectonicplates@339b0c56563c118307b1f4542703047f5f698fae/GeoJSON/PB2002_boundaries.json')
  .then(r=>r.json()).then(geo=>{
    plateGeo = geo; updateGlobePlates();
    const plateCss = getComputedStyle(document.documentElement).getPropertyValue('--plate').trim();
    for(const shift of [-360,0,360]){
      L.geoJSON(geo,{pane:'plates',
        coordsToLatLng:c=>L.latLng(c[1],c[0]+shift),
        style:{color:plateCss,weight:1.2,opacity:.4},
        onEachFeature:(f,l)=>{
          const a=f.properties.PlateA,b=f.properties.PlateB;
          l.bindTooltip(plateTip(a,b),{sticky:true,className:'plate-tip'});
          l.on('mouseover',()=>l.setStyle({weight:2.5,opacity:.9})).on('mouseout',()=>l.setStyle({weight:1.2,opacity:.4}));
        }}).addTo(plateLayer);
      PLATE_LABELS.forEach(([c,lat,lon])=>L.marker([lat,lon+shift],{pane:'plates',interactive:false,
        icon:L.divIcon({className:'',html:`<div class="plate-label">${esc(plateName(c))}</div>`,iconSize:[0,0]})}).addTo(plateLayer));
    }
    map.attributionControl.addAttribution(T.attrPlate);
  }).catch(()=>{});

/* ---------- 3D地球（Globe.gl） ---------- */
const TEX = {
  day:  'https://cdn.jsdelivr.net/npm/three-globe@2.31.0/example/img/earth-blue-marble.jpg',
  night:'https://cdn.jsdelivr.net/npm/three-globe@2.31.0/example/img/earth-night.jpg',
  topo: 'https://cdn.jsdelivr.net/npm/three-globe@2.31.0/example/img/earth-topology.png',
  sky:  'https://cdn.jsdelivr.net/npm/three-globe@2.31.0/example/img/night-sky.png'
};
let globe=null, globeLoading=null, view='2d', plateGeo=null, platesOn=true, lastFs=[];
const hexRgb = h => [1,3,5].map(i=>parseInt(h.slice(i,i+2),16)).join(',');
const loadScript = (src,integrity) => new Promise((ok,ng)=>{const s=document.createElement('script');s.src=src;s.integrity=integrity;s.crossOrigin='anonymous';s.onload=ok;s.onerror=ng;document.head.appendChild(s)});

// プレート名ラベル（日本語を出すため HTML 要素で描く）
const globeLabels = PLATE_LABELS.map(([c,lat,lng])=>{
  const el=document.createElement('div'); el.className='globe-label'; el.textContent=plateName(c);
  return {lat,lng,el};
});
// 北極点・南極点の目印
const poleLabels = [[90,T.north,'N 90°'],[-90,T.south,'S 90°']].map(([lat,name,deg])=>{
  const el=document.createElement('div'); el.className='pole-label';
  el.innerHTML='<span class="dot"></span><b></b><small></small>';
  el.querySelector('b').textContent=name; el.querySelector('small').textContent=deg;
  return {lat,lng:0,el,alt:.36};
});
// 自転軸（極点から宇宙へのびる線）
const axisPaths = [[90,T.north],[-90,T.south]].map(([lat,name])=>({
  pts:[[0,lat,0],[0,lat,.12],[0,lat,.24],[0,lat,.34]], color:'rgba(255,255,255,.8)', tip:esc(T.axis(name))}));

// 地球の裏側に回ったラベルを隠す
function updateLabelVisibility(){
  if(!globe) return;
  const pov=globe.pointOfView(), r=Math.PI/180;
  globeLabels.concat(poleLabels).forEach(l=>{
    const cos=Math.sin(pov.lat*r)*Math.sin(l.lat*r)+Math.cos(pov.lat*r)*Math.cos(l.lat*r)*Math.cos((l.lng-pov.lng)*r);
    l.el.style.display = cos>0.25 ? '' : 'none';
  });
}

function ensureGlobe(){
  if(globe) return Promise.resolve(globe);
  if(globeLoading) return globeLoading;
  globeLoading = loadScript('https://cdn.jsdelivr.net/npm/globe.gl@2.33.0/dist/globe.gl.min.js','sha384-RdB5K07KIDe+WTwJoZTo3f5rEQoDav49ZzIkIHNgojP7V/oBX4Ovo8BhYKwi8rp1').then(()=>{
    const el=$('globe');
    globe = Globe()(el)
      .width(el.clientWidth).height(el.clientHeight)
      .globeImageUrl(TEX.day).bumpImageUrl(TEX.topo).backgroundImageUrl(TEX.sky)
      .showAtmosphere(true).atmosphereColor('#4fb3d9').atmosphereAltitude(.18)
      // 地震：マグニチュードで大きさ・色が変わる平たい円
      .pointLat('lat').pointLng('lng').pointAltitude('alt').pointRadius('r').pointColor('fill')
      .pointResolution(24).pointsMerge(false).pointsTransitionDuration(0)
      .pointLabel('tip').onPointClick(d=>focusQuake(d.f))
      // 柱から少し外れた場所をクリックしても、近くの地震を選ぶ
      .onGlobeClick(({lat,lng})=>{const f=nearestQuake(lat,lng); if(f) focusQuake(f);})
      .onPathClick((d,e,c)=>{const f=c&&nearestQuake(c.lat,c.lng); if(f) focusQuake(f);})
      // 1時間以内の地震：広がる波紋
      .ringLat('lat').ringLng('lng').ringColor(d=>t=>`rgba(${d.rgb},${Math.sqrt(1-t)*d.a})`)
      .ringMaxRadius('maxR').ringPropagationSpeed(d=>d.maxR/1.6).ringRepeatPeriod('period')
      // プレート境界
      .pathPoints('pts').pathPointLat(p=>p[1]).pathPointLng(p=>p[0]).pathPointAlt(p=>p[2]??.004)
      .pathColor(d=>d.color||'rgba(199,125,255,.45)').pathLabel('tip').pathTransitionDuration(0)
      .htmlLat('lat').htmlLng('lng').htmlAltitude(d=>d.alt??.02).htmlElement('el')
      .onZoom(updateLabelVisibility)
      .pointOfView({lat:30,lng:140,altitude:2.2},0);
    const ctl=globe.controls(); ctl.autoRotate=true; ctl.autoRotateSpeed=.35;

    // タッチパッド：2本指でなぞる → 地球を回す / ピンチ・Ctrl+ホイール → 拡大・縮小
    el.addEventListener('wheel',e=>{
      e.preventDefault(); e.stopPropagation();
      const unit = e.deltaMode===1 ? 16 : e.deltaMode===2 ? 400 : 1;
      const pov=globe.pointOfView();
      if(e.ctrlKey){
        pov.altitude=Math.max(.25,Math.min(5,pov.altitude*(1+e.deltaY*unit*.01)));
      }else{
        const k=pov.altitude*.06;
        pov.lng+=e.deltaX*unit*k;
        pov.lat=Math.max(-85,Math.min(85,pov.lat-e.deltaY*unit*k));
      }
      globe.pointOfView(pov,0); updateLabelVisibility();
    },{passive:false,capture:true});

    // 地震の近くにマウスが来たら、指の形のカーソルにする
    el.addEventListener('mousemove',e=>{
      const c=globe.toGlobeCoords?.(e.offsetX,e.offsetY);
      el.style.cursor = c && nearestQuake(c.lat,c.lng) ? 'pointer' : 'grab';
    });

    new ResizeObserver(()=>{ if(!el.hidden) globe.width(el.clientWidth).height(el.clientHeight); }).observe($('stage'));
    updateGlobe(lastFs); updateGlobePlates(); updateLabelVisibility();
    return globe;
  });
  globeLoading.catch(()=>{ globeLoading=null; });
  return globeLoading;
}

// クリックした場所の近くにある地震を探す（引いて見ているときほど、広い範囲から探す）
function nearestQuake(lat,lng){
  if(!globe) return null;
  const r=Math.PI/180, tol=Math.max(.8,Math.min(6,globe.pointOfView().altitude*2.5));
  let best=null, bestD=tol;
  lastFs.forEach(f=>{
    const [lo,la]=f.geometry.coordinates;
    if(Math.abs(la-lat)>tol) return;
    const d=Math.acos(Math.min(1,Math.sin(lat*r)*Math.sin(la*r)+Math.cos(lat*r)*Math.cos(la*r)*Math.cos((lo-lng)*r)))/r;
    if(d<bestD || (d===bestD && best && (f.properties.mag??0)>(best.properties.mag??0))){ best=f; bestD=d; }
  });
  return best;
}
function updateGlobe(fs){
  lastFs=fs;
  if(!globe) return;
  const now=Date.now();
  const pts=fs.map(f=>{
    const [lng,lat]=f.geometry.coordinates,m=Math.max(0,f.properties.mag??0);
    // 平たい円：半径は2D地図と同じ考え方（M1ごとに約1.6倍）。小さい地震ほど少し上に重ねて、大きい円に隠れないようにする
    const fresh = now-f.properties.time<3600_000;
    return {lat,lng,f,c:color(m),fill:`rgba(${hexRgb(color(m))},${fresh?1:.85})`,alt:.002+(10-m)*.0005,r:Math.max(.35,.12*Math.pow(1.6,m)),
      tip:`<b>M${m.toFixed(1)}</b> ${esc(f.properties.place||T.unknown)}<br>${fmt(f.properties.time)}`};
  });
  globe.pointsData(pts);
  // 波紋：すべての地震に付ける（新しい順に最大300件）。1時間以内の地震は濃く・速く繰り返す
  globe.ringsData(pts.slice(0,300).map(d=>{
    const fresh=now-d.f.properties.time<3600_000;
    return {lat:d.lat,lng:d.lng,rgb:hexRgb(d.c),a:fresh?1:.9,period:fresh?1200:2600,maxR:d.r*(fresh?3:2.2)};
  }));
}
function updateGlobePlates(){
  if(!globe) return;
  globe.pathsData(axisPaths.concat(platesOn && plateGeo ? plateGeo.features.map(f=>({pts:f.geometry.coordinates,
    tip:plateTip(f.properties.PlateA,f.properties.PlateB)})) : []));
  globe.htmlElementsData(poleLabels.concat(platesOn ? globeLabels : []));
}
// 地震の集まりの中心へ地球を向ける
function globeFit(fs){
  if(!globe || !fs.length) return;
  const r=Math.PI/180; let x=0,y=0,z=0;
  fs.forEach(f=>{const [lng,lat]=f.geometry.coordinates;x+=Math.cos(lat*r)*Math.cos(lng*r);y+=Math.cos(lat*r)*Math.sin(lng*r);z+=Math.sin(lat*r)});
  const lat=Math.atan2(z,Math.hypot(x,y))/r, lng=Math.atan2(y,x)/r;
  const spread=Math.max(...fs.map(f=>{const [lo,la]=f.geometry.coordinates;
    return Math.acos(Math.min(1,Math.sin(lat*r)*Math.sin(la*r)+Math.cos(lat*r)*Math.cos(la*r)*Math.cos((lo-lng)*r)))/r}));
  setSpin(false);
  globe.pointOfView({lat,lng,altitude:Math.max(.8,Math.min(2.5,.5+spread/40))},1200);
}
function focusQuake(f){
  const [lng,lat]=f.geometry.coordinates;
  setSpin(false);
  globe.pointOfView({lat,lng,altitude:1},1200);
  const card=$('card'); card.innerHTML='';
  const x=document.createElement('button'); x.className='x'; x.textContent='✕'; x.setAttribute('aria-label',T.close); x.onclick=()=>card.hidden=true;
  card.append(quakeInfo(f),x); card.hidden=false;
}
function setSpin(on){
  if(globe) globe.controls().autoRotate=on;
  $('spin').textContent=T.spin+' '+(on?'ON':'OFF'); $('spin').setAttribute('aria-pressed',on);
}

async function setView(v){
  view=v;
  try{ localStorage.setItem('quake-view',v); }catch{}
  $('v2d').setAttribute('aria-pressed',v==='2d'); $('v3d').setAttribute('aria-pressed',v==='3d');
  $('globeOpts').hidden = v!=='3d';
  $('card').hidden = true;
  if(v==='3d'){
    $('map').hidden=true; $('globe').hidden=false;
    const prev=$('status').textContent; $('status').textContent=T.loading3d;
    try{
      await ensureGlobe();
      globe.width($('globe').clientWidth).height($('globe').clientHeight).resumeAnimation();
      $('status').textContent=prev;
    }catch{
      $('status').textContent=T.fail3d;
      setView('2d');
    }
  }else{
    $('globe').hidden=true; $('map').hidden=false;
    if(globe) globe.pauseAnimation();
    map.invalidateSize();
  }
}

let all = [], seen = new Set(), first = true, soundOn = false;
let selected = null;   // 選択中の国（英語名）。null = すべて
let query = '';        // 自由入力の検索語

function beep(){try{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();
  o.frequency.value=880;g.gain.setValueAtTime(.2,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+.4);
  o.connect(g).connect(a.destination);o.start();o.stop(a.currentTime+.4)}catch{}}

async function load(){
  $('status').textContent=T.updating;
  try{
    const r = await fetch(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${$('feed').value}.geojson`);
    if(!r.ok) throw new Error(r.status);
    const data = await r.json();
    all = data.features.sort((a,b)=>b.properties.time-a.properties.time);
    all.forEach(f=>f.country=countryOf(f));
    let fresh=0;
    all.forEach(f=>{ if(!first && !seen.has(f.id)) fresh++; seen.add(f.id); });
    if(fresh && soundOn) beep();
    if(fresh && document.hidden) document.title=`(${fresh}) ${BASE_TITLE}`;
    first=false;
    render(false);
    renderOptions();
    $('status').textContent=T.updated(fmt(Date.now()));
  }catch(e){
    $('status').textContent=T.failData;
  }
}
// 国境データの読み込みが後から終わったら、国の判定をやり直す
borders.then(()=>{ if(all.length){ all.forEach(f=>f.country=countryOf(f)); render(false); renderOptions(); } });

function matches(f){
  if(selected) return f.country===selected;
  if(!query) return true;
  const q=query.toLowerCase();
  return [f.country, JA[f.country]||'', label(f.country), f.properties.place||''].some(s=>s.toLowerCase().includes(q));
}

function render(fit){
  const fs = all.filter(matches);
  layer.clearLayers();
  const list=$('list'); list.innerHTML='';
  const pts=[];
  fs.forEach(f=>{
    const p=f.properties,[lon,lat,depth]=f.geometry.coordinates,m=p.mag??0;
    pts.push([lat,lon]);
    const isNew = Date.now()-p.time < 3600_000;
    // 地図を左右にスライドして出てくる隣の世界地図にも、同じ地震を描く
    const mks=[-360,0,360].map(shift=>L.circleMarker([lat,lon+shift],{radius:radius(m),color:color(m),fillColor:color(m),fillOpacity:isNew?.75:.4,weight:isNew?2:1})
      .bindPopup(()=>quakeInfo(f)).addTo(layer));

    const li=document.createElement('li'); li.tabIndex=0;
    li.innerHTML=`<div class="mag" style="background:${color(m)}">${m.toFixed(1)}</div>
      <div><div class="place"></div><div class="country"></div><div class="time">${fmt(p.time)}${T.sep}${ago(p.time)}${T.sep}${T.depth} ${depth.toFixed(0)} km</div>${p.tsunami?`<div class="tsu">${T.tsunami}${T.sep}${T.tsunamiNote}</div>`:''}</div>`;
    li.querySelector('.place').textContent=p.place||T.unknown;
    li.querySelector('.country').textContent=label(f.country);
    const go=()=>{
      if(view==='3d' && globe) focusQuake(f);
      else {
        // いま見ている世界地図にいちばん近い側の円へ移動する
        const k=Math.max(-1,Math.min(1,Math.round((map.getCenter().lng-lon)/360)));
        map.flyTo([lat,lon+k*360],Math.max(map.getZoom(),5)); mks[k+1].openPopup();
      }
    };
    li.onclick=go; li.onkeydown=e=>{if(e.key==='Enter')go()};
    list.appendChild(li);
  });
  if(!fs.length){const li=document.createElement('li');li.className='none';li.textContent=T.none;list.appendChild(li);}
  $('sCount').textContent=fs.length;
  $('sMax').textContent=fs.length?Math.max(...fs.map(f=>f.properties.mag??0)).toFixed(1):'–';
  $('sJp').textContent = LANG==='en' ? fs.filter(f=>(f.properties.mag??0)>=5).length : fs.filter(f=>nearJapan(f.geometry.coordinates)).length;
  updateGlobe(fs);
  if(fit && pts.length){
    if(view==='3d') globeFit(fs);
    else if(pts.length===1) map.flyTo(pts[0],5);
    else map.flyToBounds(pts,{padding:[40,40],maxZoom:6});
  }
}

/* ---------- 国の検索付きドロップダウン ---------- */
const input=$('country'), opts=$('opts');
let active=-1, shown=[];

function countsByCountry(){
  const c={}; all.forEach(f=>c[f.country]=(c[f.country]||0)+1);
  return Object.entries(c).sort((a,b)=>b[1]-a[1] || label(a[0]).localeCompare(label(b[0]),LANG));
}
function renderOptions(){
  if(opts.hidden) return;
  const q=input.value.trim().toLowerCase();
  const rows=countsByCountry();
  shown = [[null,all.length], ...rows].filter(([en])=>{
    if(!q || (selected && input.value===label(selected))) return true;
    return en===null ? false : [en, JA[en]||'', label(en)].some(s=>s.toLowerCase().includes(q));
  });
  opts.innerHTML='';
  if(!shown.length){
    const li=document.createElement('li');li.className='empty';
    li.textContent=T.noCountry(input.value);opts.appendChild(li);
  }
  shown.forEach(([en,n],i)=>{
    const li=document.createElement('li'); li.role='option'; li.id='opt'+i;
    li.setAttribute('aria-selected', i===active);
    li.innerHTML='<span class="t"></span><span class="n"></span>';
    li.querySelector('.t').textContent= en===null ? T.all : label(en);
    li.querySelector('.n').textContent=T.count(n);
    li.onmousedown=e=>{e.preventDefault(); choose(en)};
    opts.appendChild(li);
  });
  input.setAttribute('aria-activedescendant', active>=0?'opt'+active:'');
}
function openOpts(){ opts.hidden=false; input.setAttribute('aria-expanded','true'); active=-1; renderOptions(); }
function closeOpts(){ opts.hidden=true; input.setAttribute('aria-expanded','false'); }
function choose(en){
  selected=en; query='';
  input.value = en ? label(en) : '';
  $('clear').hidden = !en;
  closeOpts(); render(true);
}
function search(text){
  selected=null; query=text.trim();
  $('clear').hidden = !query;
  closeOpts(); render(true);
}

input.addEventListener('focus',openOpts);
input.addEventListener('input',()=>{ selected=null; active=-1; if(opts.hidden) openOpts(); else renderOptions(); });
input.addEventListener('blur',()=>setTimeout(closeOpts,100));
input.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){ e.preventDefault(); if(opts.hidden) openOpts(); active=Math.min(active+1,shown.length-1); renderOptions(); opts.querySelector('#opt'+active)?.scrollIntoView({block:'nearest'}); }
  else if(e.key==='ArrowUp'){ e.preventDefault(); active=Math.max(active-1,0); renderOptions(); opts.querySelector('#opt'+active)?.scrollIntoView({block:'nearest'}); }
  else if(e.key==='Enter'){
    e.preventDefault();
    if(active>=0 && shown[active]) choose(shown[active][0]);
    else if(shown.length===1 && shown[0][0]!==null) choose(shown[0][0]);   // 候補が1つだけならそれを選ぶ
    else if(input.value.trim()) search(input.value);
    else choose(null);
    input.blur();
  }
  else if(e.key==='Escape'){ closeOpts(); }
});
$('toggle').onclick=()=>{ if(opts.hidden){ input.focus(); } else { input.blur(); } };
$('clear').onclick=()=>{ choose(null); if(view==='3d') globe?.pointOfView({lat:30,lng:140,altitude:2.2},1200); else map.flyTo([20,140],2); };

/* ---------- その他の操作 ---------- */
$('reload').onclick=load;
$('plates').onclick=e=>{
  platesOn=!platesOn;
  platesOn?plateLayer.addTo(map):map.removeLayer(plateLayer);
  updateGlobePlates();
  e.target.textContent=T.plates+' '+(platesOn?'ON':'OFF'); e.target.setAttribute('aria-pressed',platesOn);
};
$('v2d').onclick=()=>setView('2d');
$('v3d').onclick=()=>setView('3d');
$('spin').onclick=()=>setSpin(!globe?.controls().autoRotate);
$('tex').onclick=e=>{
  const night=e.target.getAttribute('aria-pressed')!=='true';
  globe?.globeImageUrl(night?TEX.night:TEX.day);
  e.target.setAttribute('aria-pressed',night);
};
try{ if(localStorage.getItem('quake-view')==='3d') setView('3d'); }catch{}
$('feed').onchange=()=>{seen=new Set();first=true;load()};
$('sound').onclick=e=>{soundOn=!soundOn;e.target.textContent=T.sound+' '+(soundOn?'ON':'OFF');e.target.setAttribute('aria-pressed',soundOn);if(soundOn)beep()};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)document.title=BASE_TITLE});
load(); setInterval(load,REFRESH);
