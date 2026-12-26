'use strict';
// Records a short film in the window of a test, so that none has to lie in the repository. With `more` it is made that many bytes longer by a part players skip.
const fs = require('node:fs');
module.exports = async (js, file, more = 0) => {
  const type = /webm$/.test(file) ? 'video/webm;codecs=vp9' : 'video/mp4;codecs=avc1.42001f';
  const b = Buffer.from(await js(`const c=document.createElement('canvas');c.width=640;c.height=360;const g=c.getContext('2d');const r=new MediaRecorder(c.captureStream(30),{mimeType:'${type}',videoBitsPerSecond:2e7});const l=[];r.ondataavailable=e=>l.push(e.data);r.start();const t=setInterval(()=>{for(let i=0;i<400;i++){g.fillStyle='hsl('+Math.random()*360+' 60% 45%)';g.fillRect(Math.random()*640,Math.random()*360,40,40)}},33);await new Promise(r=>setTimeout(r,2500));clearInterval(t);const e=new Promise(x=>r.onstop=x);r.stop();await e;const a=new Uint8Array(await new Blob(l).arrayBuffer());let s='';for(let i=0;i<a.length;i+=30000)s+=String.fromCharCode(...a.subarray(i,i+30000));return btoa(s)`), 'base64');
  fs.writeFileSync(file, b); if (more) { const f = Buffer.alloc(more); f.writeUInt32BE(more); f.write('free', 4); fs.appendFileSync(file, f); }
};
