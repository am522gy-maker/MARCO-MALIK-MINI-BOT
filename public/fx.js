// LIVE background: blood drips, rain, drifting embers & rose petals, lightning flashes
(function(){
const c=document.getElementById('fx');if(!c)return;const x=c.getContext('2d');let W,H;
function size(){W=c.width=innerWidth;H=c.height=innerHeight}size();addEventListener('resize',size);
const R=(a,b)=>a+Math.random()*(b-a);
const rain=[...Array(110)].map(()=>({x:R(0,W),y:R(0,H),l:R(10,26),v:R(10,20)}));
const blood=[...Array(34)].map(()=>({x:R(0,W),y:R(-H,0),r:R(1.5,4.5),v:R(1.5,5),t:R(20,90)}));
const ember=[...Array(60)].map(()=>({x:R(0,W),y:R(0,H),r:R(.8,2.6),v:R(.3,1.4),d:R(0,6)}));
const petal=[...Array(18)].map(()=>({x:R(0,W),y:R(-H,0),s:R(6,13),v:R(.6,1.8),d:R(0,6),a:R(0,6)}));
let flash=0;
setInterval(()=>{if(Math.random()<.4)flash=1},4500);
function frame(){
x.clearRect(0,0,W,H);
if(flash>0){x.fillStyle=`rgba(255,40,60,${flash*.18})`;x.fillRect(0,0,W,H);flash-=.04}
x.strokeStyle='rgba(255,70,90,.28)';x.lineWidth=1;x.beginPath();
for(const p of rain){x.moveTo(p.x,p.y);x.lineTo(p.x-2,p.y+p.l);p.y+=p.v;p.x-=.6;if(p.y>H){p.y=-30;p.x=R(0,W+40)}}x.stroke();
for(const b of blood){const g=x.createLinearGradient(b.x,b.y-b.t,b.x,b.y);g.addColorStop(0,'rgba(120,0,10,0)');g.addColorStop(1,'rgba(220,10,30,.9)');
x.strokeStyle=g;x.lineWidth=b.r*.9;x.beginPath();x.moveTo(b.x,b.y-b.t);x.lineTo(b.x,b.y);x.stroke();
x.fillStyle='#e0001a';x.shadowColor='#ff1a2e';x.shadowBlur=10;x.beginPath();x.arc(b.x,b.y,b.r,0,7);x.fill();x.shadowBlur=0;
b.y+=b.v;b.v+=.02;if(b.y-b.t>H){b.y=R(-200,-10);b.x=R(0,W);b.v=R(1.5,4)}}
for(const e of ember){e.d+=.02;e.x+=Math.sin(e.d)*.6;e.y-=e.v;x.fillStyle=`rgba(255,${80+Math.sin(e.d*3)*60|0},40,.8)`;x.beginPath();x.arc(e.x,e.y,e.r,0,7);x.fill();if(e.y<-5){e.y=H+5;e.x=R(0,W)}}
for(const p of petal){p.d+=.025;p.a+=.03;p.x+=Math.sin(p.d)*1.2;p.y+=p.v;x.save();x.translate(p.x,p.y);x.rotate(p.a);x.fillStyle='rgba(190,0,25,.85)';x.shadowColor='#ff1a2e';x.shadowBlur=8;
x.beginPath();x.ellipse(0,0,p.s*.6,p.s,0,0,7);x.fill();x.restore();if(p.y>H+20){p.y=-20;p.x=R(0,W)}}
requestAnimationFrame(frame)}
frame();
})();
