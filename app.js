'use strict';
const $=id=>document.getElementById(id);
$('print').onclick=()=>window.print();
const git='https://github.com/PRATYAKSHA-PRASAD/DETECTRA/blob/main/docs/night-01/';
function draw(){
 const c=$('sun'),ctx=c.getContext('2d'),w=c.width=c.clientWidth*2,h=c.height=c.clientHeight*2;
 ctx.scale(w/720,h/415);
 const cx=427,cy=190;
 const glow=ctx.createRadialGradient(cx,cy,10,cx,cy,249);
 glow.addColorStop(0,'#b7fa613e');glow.addColorStop(1,'#b7fa6100');ctx.fillStyle=glow;ctx.fillRect(0,0,720,415);
 for(let j=0;j<172;j++){
 const x=(Math.sin(j*26.1)*9434%1+1)*360,y=(Math.cos(j*17)*890%1+1)*138;
 ctx.fillStyle=j%9?'#dffdbb66':'#fff';ctx.fillRect(x,y,j%9?1:2,j%9?1:2)
 }
 ctx.strokeStyle='#d2ff8e32';ctx.lineWidth=.8;
 for(let r of [119,156,191]){ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke()}
 const grad=ctx.createLinearGradient(0,89,0,267);grad.addColorStop(0,'#ebffa7');grad.addColorStop(.55,'#bbf76c');grad.addColorStop(1,'#5ca641');
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,95,0,Math.PI*2);ctx.clip();ctx.fillStyle=grad;ctx.fillRect(320,90,210,56);
 for(let y=146;y<291;y+=6)ctx.fillRect(320,y,210,Math.max(1,6-(y-145)/26));ctx.restore();
 for(let j=0;j<54;j++){
 ctx.beginPath();
 for(let x=0;x<=722;x+=2){
 const y=229+2.88*j+25*Math.sin(x*.014+j*.022)+12*Math.sin(x*.031-j*.055)-63*Math.exp(-(((x-578+j*2)/83)**2))-28*Math.exp(-(((x-250-j*.7)/63)**2))+8*Math.sin(x*.043+j*.05);
 if(!x)ctx.moveTo(0,y);else ctx.lineTo(x,y)
 }
 ctx.lineTo(722,450);ctx.lineTo(0,450);ctx.closePath();ctx.fillStyle='#0a0d0e';ctx.fill();ctx.strokeStyle='rgba(193,245,132,'+(.72*(1-j/54))+')';ctx.stroke()
 }
}
draw();window.addEventListener('resize',draw);
const items=[
 ['Checkout','Missed discount','The $5 bug that almost got away','$50.00','$50.00','$45.00','checkout',5000,'Spend exactly $50 and the discount disappears. Include $50 in the offer, then check one cent either way.',4500,'M2 3h3l3 13h11l3-9H6 M10 20h.1 M18 20h.1'],
 ['Postage','Extra shipping charge','The parcel that gained 75¢','500 g','$4.25','$3.50','postage',500,'At exactly 500 g, the scale thinks we owe another 75¢. Keep the base rate through 500 g. Check 499 g and 501 g.',350,'M2 5h12v12H2z M14 9h4l4 5v3h-8 M6 19h.1 M18 19h.1'],
 ['Packing','Unneeded second box','584 sightings of an empty box','12 items','2 boxes','1 box','cartons',12,'Twelve items fill one carton. The second one ships air. Check exact multiples of 12, then try zero, 11 and 13.',1,'M2 7l10-5 10 5v11l-10 5-10-5z M2 7l10 5 10-5 M12 12v11 M7 4.5l10 5']];
let checks=[];
function neighbour(fn){
 const a=checks.filter(x=>x.name===fn+'_faulty');
 if(!a.length)return;
 $('neighbours').innerHTML='<label>Separate copy · input → verified output</label><div>'+a.map(x=>'<code>'+x.input+' → '+x.actual.value+' ✓</code>').join('')+'</div>'
}
function show(i){
 [...$('tabs').children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
 const [,,title,input,actual,expected,fn,n,action,value]=items[i];
 $('detail').innerHTML='<div class="line"><h3>'+title+'</h3><span class="mono">'+(i===2?'584 FAILURES':'1 FAILURE')+'</span></div><div class="values">'+[input,actual,expected].map((v,j)=>'<div><label>'+['Input','Observed','Expected'][j]+'</label><b>'+v+'</b></div>').join('')+'</div><p>'+action+'</p><div class="line"><code>assert '+fn+'_faulty('+n+') == '+value+'</code><a href="'+git+'test_'+fn+'_faulty_'+n+'.py">Regression test ↗</a></div><div id="neighbours"></div>';neighbour(fn);
}
items.forEach(([title,sub,...data],i)=>{
 let btn=document.createElement('button');btn.innerHTML='<svg viewBox="0 0 24 26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+data.at(-1)+'"/></svg><span><b>'+title+'</b><small>'+sub+'</small></span><span class="index">0'+(i+1)+'</span>';btn.onclick=()=>show(i);$('tabs').append(btn)
});show(0);
$('flow').innerHTML=['Scout','Architect','Challenger','Investigator'].map((n,i)=>'<div><span class="mono">0'+(i+1)+(i===3?' ✓':' →')+'</span><strong>'+n+'</strong><p>'+['Reads the contract and identifies the risk.','Picks boundary values and flags missing answers.','Generates a repeatable batch of inputs.','Compares results and saves a failing test.'][i]+'</p></div>').join('');
const clock=(ms,prec=8)=>new Date(ms+19800000).toISOString().slice(11,11+prec);
async function get(path){const r=await fetch(path);if(!r.ok)throw Error('Report unavailable');return r.text()}
function timeline(csv){
 const events=csv.trim().split(/\r?\n/).slice(1).map(l=>{const [t,event,task]=l.split(',');return {time:Date.parse(t),event,task}});
 const first=events[0].time,last=events.at(-1).time,step=300000;
 const parts=Array.from({length:Math.ceil((last-first)/step)},()=>({count:0,batches:[]}));
 const all=new Map(),done=new Set();
 for(const e of events){
 const [role,round,fn]=e.task.split(':'),id=fn+' · '+round;
 const group=parts[Math.floor((e.time-first)/step)];
 if(e.event==='completed'){if(done.has(e.task))throw Error('Repeated completion');done.add(e.task);group.count++}
 if(role==='challenger'&&e.event==='completed'){all.set(id,[e.time]);group.batches.push(id)}
 if(role==='investigator')all.get(id).push(e.time);
 }
 $('count').textContent=done.size.toLocaleString('en-US')+' unique · '+events.length.toLocaleString('en-US')+' events';
 const max=Math.max(...parts.map(p=>p.count));let current=0;
 const sel=$('batches');
 function trace(){
 const seq=all.get(sel.value);
 $('trace').innerHTML=seq?seq.map((t,i)=>'<div><span class="mono">'+clock(t,12)+' IST</span>'+['Challenger saves inputs','Investigator starts · +'+(seq[1]-seq[0])+' ms','Investigator saves results'][i]+'</div>').join(''):'No new batch started in this interval.';
 }
 sel.onchange=trace;
 function select(i){
 current=i;const p=parts[i],start=first+i*step;
 $('window').textContent=clock(start)+' – '+clock(Math.min(start+step,last))+' IST · '+p.count+' completions';
 [...$('bars').children].forEach((b,j)=>{b.classList.toggle('on',i===j);b.setAttribute('aria-pressed',i===j);b.tabIndex=i===j?0:-1});
 $('prev').disabled=i===0;$('next').disabled=i===parts.length-1;
 sel.replaceChildren(...p.batches.map(id=>new Option(id.replace(' · ',' · round '),id)));
 if(!i)sel.value='cartons_faulty · 0';sel.disabled=!p.batches.length;trace()
 }
 parts.forEach((p,i)=>{
 let b=document.createElement('button');b.style.height=100*p.count/max+'%';b.title=clock(first+i*step)+' IST · '+p.count+' completions';b.setAttribute('aria-label',b.title);b.onclick=()=>select(i);
 b.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();select(Math.min(parts.length-1,Math.max(0,i+(e.key==='ArrowLeft'?-1:1))));$('bars').children[current].focus()}};$('bars').append(b)
 });$('prev').onclick=()=>select(current-1);$('next').onclick=()=>select(current+1);select(0)
}
function recovery(body){
 const rows=body.trim().split(/\r?\n/).map(s=>JSON.parse(s)),k=rows.findIndex(x=>x.event==='recovered'),tasks=a=>a.filter(x=>x.event==='completed').map(x=>x.task);
 const total=tasks(rows),prior=tasks(rows.slice(0,k));
 if(k<0||rows[k+1].task!==rows[k-1].task)throw Error('Recovery not confirmed');
 $('ticks').innerHTML='<i></i>'.repeat(total.length);
 $('restart').textContent=prior.length+' tasks were already saved. The interrupted checkout check started again. The remaining '+(total.length-prior.length)+' completions include that retry.';
 let timer;
 function frame(i){
 const finished=tasks(rows.slice(0,i+1));$('phase').textContent=i<k?'Before interruption':i===k?'Restart detected':i===rows.length-1?'Run complete':'Resuming from checkpoint';
 $('recoverTime').textContent=rows[i].timestamp.slice(11,23)+' UTC';
 [...$('ticks').children].forEach((el,j)=>el.classList.toggle('on',j<finished.length));
 $('tally').textContent=finished.length+' completed · '+(finished.length-new Set(finished).size)+' duplicates'
 }
 frame(rows.length-1);
 $('replay').onclick=()=>{clearTimeout(timer);let i=0;function tick(){frame(i);if(i<rows.length-1)timer=setTimeout(tick,i++===k?1650:76)}tick()}
}
get('timeline.csv').then(timeline).catch(()=>{$('count').textContent='Log unavailable · open CSV'});
get('events.jsonl').then(recovery).catch(()=>{$('phase').textContent='Log unavailable';$('replay').disabled=true});
get('validation.json').then(s=>{const a=JSON.parse(s).verification.checks;checks=a;neighbour(items[[...$('tabs').children].findIndex(x=>x.getAttribute('aria-pressed')==='true')][6]);$('nine').textContent=a.filter(x=>x.verdict==='correct').length+' of '+a.length+' checks passed'}).catch(()=>{});
const dialog=document.querySelector('dialog'),v=document.querySelector('video');
$('watch').onclick=()=>{dialog.showModal();v.play().catch(()=>{})};$('close').onclick=()=>dialog.close();dialog.onclose=()=>v.pause();
if(location.hash==='#demo' && $('watch').style.display!=='none')dialog.showModal();
const chapters=[[0,'Intro'],[22,'Tirion'],[31,'Agents'],[58,'Overnight'],[81,'Dashboard'],[103,'Restart'],[128,'Security'],[138,'Review']];
for(let [t,label] of chapters){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{v.currentTime=t;v.play()};$('chapters').append(b)}
v.ontimeupdate=()=>[...$('chapters').children].forEach((b,i)=>b.classList.toggle('on',v.currentTime>=chapters[i][0]&&v.currentTime<(chapters[i+1]?.[0]??Infinity)));

