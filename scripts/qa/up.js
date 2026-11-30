// Prototype QA check: mean camera "up" direction in world coordinates (orientation check).
// Usage: node scripts/qa/up.js <COLMAP TXT model dir>
const fs=require('fs');const L=fs.readFileSync(process.argv[2]+'/images.txt','utf8').split('\n').filter(l=>l&&l[0]!=='#');
let up=[0,0,0],n=0;for(let i=0;i<L.length;i+=2){const p=L[i].trim().split(/\s+/);const [qw,qx,qy,qz]=p.slice(1,5).map(Number);
// camera y axis (down in image) in world = second row of R
const ry=[2*(qx*qy+qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz-qx*qw)];up=up.map((v,k)=>v-ry[k]);n++;}
const m=Math.hypot(...up);console.log('mean camera UP in world:',up.map(v=>(v/m).toFixed(3)).join(' '),'(n='+n+')');
