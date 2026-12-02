// Prototype QA check: registered frames, step jumps, first/last camera distance.
// Usage: node scripts/qa/loop.js <COLMAP TXT model dir>
const fs=require('fs');const L=fs.readFileSync(process.argv[2]+'/images.txt','utf8').split('\n').filter(l=>l&&l[0]!=='#');
const cams=[];for(let i=0;i<L.length;i+=2){const p=L[i].trim().split(/\s+/);const [qw,qx,qy,qz,tx,ty,tz]=p.slice(1,8).map(Number);
const R=[[1-2*(qy*qy+qz*qz),2*(qx*qy-qz*qw),2*(qx*qz+qy*qw)],[2*(qx*qy+qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz-qx*qw)],[2*(qx*qz-qy*qw),2*(qy*qz+qx*qw),1-2*(qx*qx+qy*qy)]];
cams.push({n:p[9],C:[0,1,2].map(j=>-(R[0][j]*tx+R[1][j]*ty+R[2][j]*tz))});}
cams.sort((a,b)=>a.n<b.n?-1:1);const d=(a,b)=>Math.hypot(...[0,1,2].map(k=>a[k]-b[k]));
const steps=[];for(let i=1;i<cams.length;i++)steps.push(d(cams[i].C,cams[i-1].C));const med=[...steps].sort((a,b)=>a-b)[steps.length>>1];
const mc=[0,1,2].map(k=>cams.reduce((s,c)=>s+c.C[k],0)/cams.length);const rad=cams.map(c=>d(c.C,mc));const R0=[...rad].sort((a,b)=>a-b)[rad.length>>1];
let ang=0;for(let i=1;i<cams.length;i++){const a=[0,1,2].map(k=>cams[i-1].C[k]-mc[k]),b=[0,1,2].map(k=>cams[i].C[k]-mc[k]);ang+=Math.acos(Math.max(-1,Math.min(1,(a[0]*b[0]+a[1]*b[1]+a[2]*b[2])/(Math.hypot(...a)*Math.hypot(...b)))));}
const f=cams[0],l=cams[cams.length-1];
console.log('registered',cams.length,'first',f.n,'last',l.n);
console.log('median step',med.toFixed(3),'orbit radius ~',R0.toFixed(2),'swept angle ~',(ang*180/Math.PI).toFixed(0),'deg');
console.log('first<->last distance',d(f.C,l.C).toFixed(2),'=',(d(f.C,l.C)/med).toFixed(0),'median steps,',(d(f.C,l.C)/R0*100).toFixed(0)+'% of orbit radius');
// nearest camera to the first among the last 30% of frames
let best=[1e9,''];for(const c of cams.slice(Math.floor(cams.length*0.7))){const x=d(c.C,f.C);if(x<best[0])best=[x,c.n];}
console.log('closest late frame to first:',best[1],best[0].toFixed(2),'=',(best[0]/med).toFixed(0),'steps');
const big=steps.map((s,i)=>[s/med,cams[i].n,cams[i+1].n]).filter(x=>x[0]>5);console.log('jumps >5x median step:',big.map(x=>x[1]+'->'+x[2]+' ('+x[0].toFixed(0)+'x)').join(', ')||'none');
