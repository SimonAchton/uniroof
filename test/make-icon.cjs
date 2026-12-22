'use strict';
// Draws the app icon and writes ui/icon.ico (Windows), ui/icon.icns (macOS) and ui/icon.png (Linux). Run with electron. Three overlapping pills, orange, purple and blue, whose left ends follow the tile corners, half behind frosted glass that blends them.
const {app,BrowserWindow}=require('electron'); const fs=require('node:fs'); const path=require('node:path'); const ROOT=path.join(__dirname,'..');
const O='#ff7a1a', P='#a259ff', B='#2f7bff';
const tile={dark:['#262830','#0c0d11'],light:['#ffffff','#e4e5ea']};
const shapes={
  p1:'<rect x="28" y="28" width="124" height="72" rx="36" fill="#ff7a1a"/><rect x="28" y="92" width="124" height="72" rx="36" fill="#a259ff"/><rect x="28" y="156" width="124" height="72" rx="36" fill="#2f7bff"/>',
  col3:'<circle cx="96" cy="62" r="30" fill="#ff7a1a"/><circle cx="96" cy="128" r="30" fill="#a259ff"/><circle cx="96" cy="194" r="30" fill="#2f7bff"/>',
  col4:'<circle cx="92" cy="68" r="36" fill="#ff7a1a"/><circle cx="92" cy="128" r="36" fill="#a259ff"/><circle cx="92" cy="188" r="36" fill="#2f7bff"/>',
  col:'<circle cx="104" cy="62" r="30" fill="#ff7a1a"/><circle cx="104" cy="128" r="30" fill="#a259ff"/><circle cx="104" cy="194" r="30" fill="#2f7bff"/>',
  colbig:'<circle cx="100" cy="68" r="36" fill="#ff7a1a"/><circle cx="100" cy="128" r="36" fill="#a259ff"/><circle cx="100" cy="188" r="36" fill="#2f7bff"/>',
  stack:'<circle cx="96" cy="74" r="40" fill="#ff7a1a"/><circle cx="122" cy="128" r="40" fill="#a259ff"/><circle cx="96" cy="182" r="40" fill="#2f7bff"/>',
  tri:'<circle cx="86" cy="94" r="42" fill="#ff7a1a"/><circle cx="162" cy="94" r="42" fill="#a259ff"/><circle cx="124" cy="162" r="42" fill="#2f7bff"/>',
  row:'<circle cx="66" cy="128" r="34" fill="#ff7a1a"/><circle cx="130" cy="128" r="34" fill="#a259ff"/><circle cx="194" cy="128" r="34" fill="#2f7bff"/>',
  orb:`<circle cx="100" cy="116" r="66" fill="url(#mix)"/>`,
  trio:`<g style="mix-blend-mode:screen"><circle cx="98" cy="104" r="48" fill="${O}"/><circle cx="158" cy="104" r="48" fill="${P}"/><circle cx="128" cy="154" r="48" fill="${B}"/></g>`,
  blob:`<path d="M70 86c18-40 82-46 108-12s30 82-6 108-92 22-108-10-12-50 6-86z" fill="url(#mix)"/>`,
  arc:`<g fill="none" stroke-linecap="round" stroke-width="30"><path d="M64 150a64 64 0 0 1 64-64" stroke="${O}"/><path d="M128 86a64 64 0 0 1 64 64" stroke="${P}"/><path d="M80 180a48 48 0 0 1 96 0" stroke="${B}" stroke-width="26"/></g>`,
};
const glass={
  g3:'<rect x="96" y="38" width="124" height="180" rx="34"/>',
  g4:'<rect x="92" y="42" width="128" height="172" rx="34"/>',
  colcard:'<rect x="106" y="40" width="112" height="176" rx="32"/>',
  colcard2:'<rect x="102" y="46" width="116" height="164" rx="32"/>',
  card2:'<rect x="118" y="52" width="104" height="152" rx="30"/>',
  card3:'<rect x="112" y="60" width="108" height="136" rx="30"/>',
  half:'<rect x="112" y="34" width="110" height="188" rx="30"/>',
  card:`<rect x="122" y="58" width="100" height="140" rx="30"/>`,
  slab:`<rect x="34" y="130" width="188" height="86" rx="30"/>`,
  disc:`<circle cx="168" cy="140" r="66"/>`,
  pane:`<rect x="128" y="34" width="94" height="188" rx="30"/>`,
};
const glassSvg=(n,{t,s,g})=>{ const light=t==='light'; const k=n<=32; const id='i'+Math.random().toString(36).slice(2,7);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" viewBox="0 0 256 256"><defs>
  <linearGradient id="${id}t" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="248"><stop offset="0" stop-color="${tile[t][0]}"/><stop offset="1" stop-color="${tile[t][1]}"/></linearGradient>
  <linearGradient id="${id}mix" gradientUnits="userSpaceOnUse" x1="50" y1="50" x2="200" y2="200"><stop offset="0" stop-color="${O}"/><stop offset=".5" stop-color="${P}"/><stop offset="1" stop-color="${B}"/></linearGradient>
  <linearGradient id="${id}rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${light?.95:.75}"/><stop offset=".5" stop-color="#fff" stop-opacity="${light?.35:.12}"/><stop offset="1" stop-color="#fff" stop-opacity="${light?.7:.4}"/></linearGradient>
  <linearGradient id="${id}sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${light?.55:.22}"/><stop offset=".45" stop-color="#fff" stop-opacity="${light?.18:.05}"/><stop offset="1" stop-color="#fff" stop-opacity="${light?.3:.1}"/></linearGradient>
  <clipPath id="${id}g">${glass[g]}</clipPath><clipPath id="${id}tile"><rect x="8" y="8" width="240" height="240" rx="56"/></clipPath>
  <filter id="${id}b" filterUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><feGaussianBlur stdDeviation="${k?12:22}"/></filter>
  <filter id="${id}sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="${k?3:6}" stdDeviation="${k?4:9}" flood-color="#000" flood-opacity="${light?.18:.45}"/></filter></defs>
  <g clip-path="url(#${id}tile)"><rect x="8" y="8" width="240" height="240" fill="url(#${id}t)"/>
  ${shapes[s].replaceAll('url(#mix)',`url(#${id}mix)`)}
  <g filter="url(#${id}sh)">${glass[g].replace('/>',` fill="url(#${id}t)"/>`)}</g>
  <g clip-path="url(#${id}g)"><rect x="8" y="8" width="240" height="240" fill="url(#${id}t)"/><g filter="url(#${id}b)" opacity=".95">${shapes[s].replaceAll('url(#mix)',`url(#${id}mix)`)}</g>
  ${glass[g].replace('/>',` fill="url(#${id}sheen)"/>`)}</g>
  ${glass[g].replace('/>',` fill="none" stroke="url(#${id}rim)" stroke-width="${k?5:2}"/>`)}</g>
  ${light?`<rect x="8.5" y="8.5" width="239" height="239" rx="55.5" fill="none" stroke="#000" stroke-opacity=".08"/>`:''}</svg>`; };
const svg=n=>glassSvg(n,{t:'dark',s:'p1',g:'g4'}); // the chosen design
app.disableHardwareAcceleration(); app.setPath('userData',path.join(ROOT,'dist','icon-tmp'));
const macSvg=n=>svg(n).replace('viewBox="0 0 256 256"','viewBox="-21.1 -21.1 298.2 298.2"'); // macOS icons keep a margin: the tile is 824 of 1024
app.whenReady().then(async()=>{ const sizes=[16,24,32,48,64,128,256]; const w=new BrowserWindow({width:300,height:300,show:false,frame:false,transparent:true,webPreferences:{offscreen:true}}); const png=[];
  await w.loadURL('data:text/html,<canvas id=c></canvas>');
  const draw=async(n,s)=>{ const u=await w.webContents.executeJavaScript(`new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=${n};c.getContext('2d').drawImage(i,0,0,${n},${n});ok(c.toDataURL('image/png'))};i.onerror=()=>no('image');i.src='data:image/svg+xml,'+encodeURIComponent(${JSON.stringify(s)})})`); return Buffer.from(u.split(',')[1],'base64'); }; for(const n of sizes) png.push(await draw(n,svg(n)));
  fs.writeFileSync(path.join(ROOT,'ui','icon.png'),await draw(512,svg(512)));
  const parts=[]; for(const [type,n] of [['icp4',16],['icp5',32],['ic07',128],['ic08',256],['ic09',512],['ic10',1024],['ic11',32],['ic12',64],['ic13',256],['ic14',512]]){ const b=await draw(n,macSvg(n)); const h=Buffer.alloc(8); h.write(type,'latin1'); h.writeUInt32BE(b.length+8,4); parts.push(h,b); }
  const body=Buffer.concat(parts); const top=Buffer.alloc(8); top.write('icns','latin1'); top.writeUInt32BE(body.length+8,4); fs.writeFileSync(path.join(ROOT,'ui','icon.icns'),Buffer.concat([top,body]));
  const head=Buffer.alloc(6+16*png.length); head.writeUInt16LE(1,2); head.writeUInt16LE(png.length,4); let at=head.length; png.forEach((b,i)=>{const o=6+16*i; head[o]=head[o+1]=sizes[i]%256; head.writeUInt16LE(1,o+4); head.writeUInt16LE(32,o+6); head.writeUInt32LE(b.length,o+8); head.writeUInt32LE(at,o+12); at+=b.length;});
  fs.writeFileSync(path.join(ROOT,'ui','icon.ico'),Buffer.concat([head,...png])); if(process.argv[2]&&!process.argv.at(-1).endsWith('.cjs')) { fs.writeFileSync(path.join(process.argv.at(-1),'icon256.png'),png[6]); fs.writeFileSync(path.join(process.argv.at(-1),'icon32.png'),png[2]); } console.log('ok',at,'bytes'); app.exit(0); });
