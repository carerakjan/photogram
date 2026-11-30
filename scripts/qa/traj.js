// Prototype QA check: camera azimuth/height per frame around the object (finds trajectory jumps/flips).
// Usage: node scripts/qa/traj.js <COLMAP TXT model dir>
const fs=require('fs');const L=fs.readFileSync(process.argv[2]+'/images.txt','utf8').split('\n').filter(l=>l&&l[0]!=='#');
const cams=[];for(let i=0;i<L.length;i+=2){const p=L[i].trim().split(/\s+/);const [qw,qx,qy,qz,tx,ty,tz]=p.slice(1,8).map(Number);
const R=[[1-2*(qy*qy+qz*qz),2*(qx*qy-qz*qw),2*(qx*qz+qy*qw)],[2*(qx*qy+qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz-qx*qw)],[2*(qx*qz-qy*qw),2*(qy*qz+qx*qw),1-2*(qx*qx+qy*qy)]];
cams.push({n:+p[9].match(/\d+/)[0],C:[0,1,2].map(j=>-(R[0][j]*tx+R[1][j]*ty+R[2][j]*tz)),up:[-R[1][0],-R[1][1],-R[1][2]],npts:(L[i+1].trim().split(/\s+/).length/3|0)});}
cams.sort((a,b)=>a.n-b.n);
// up = mean of camera -Y axes; centroid; azimuth in plane perpendicular to up
let up=[0,0,0];cams.forEach(c=>c.up.forEach((v,k)=>up[k]+=v));const nu=Math.hypot(...up);up=up.map(v=>v/nu);
const mc=[0,1,2].map(k=>cams.reduce((s,c)=>s+c.C[k],0)/cams.length);
let e1=[1,0,0];const dt=e1.reduce((s,v,k)=>s+v*up[k],0);e1=e1.map((v,k)=>v-dt*up[k]);const n1=Math.hypot(...e1);e1=e1.map(v=>v/n1);
const e2=[up[1]*e1[2]-up[2]*e1[1],up[2]*e1[0]-up[0]*e1[2],up[0]*e1[1]-up[1]*e1[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
for(const c of cams){const v=c.C.map((x,k)=>x-mc[k]);c.h=dot(v,up);c.az=Math.atan2(dot(v,e2),dot(v,e1))*180/Math.PI;c.r=Math.hypot(dot(v,e1),dot(v,e2));}
for(const c of cams) if(c.n%10===1||(c.n>=90&&c.n<=99)) console.log(String(c.n).padStart(4),'az',c.az.toFixed(0).padStart(5),'h',c.h.toFixed(2).padStart(6),'r',c.r.toFixed(2));
