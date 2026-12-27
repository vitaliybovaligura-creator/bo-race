import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./server.html',import.meta.url));
const capacity=150,duration=40,rooms=new Map(),lifetime=12*3600e3;
const uid=(n=16)=>randomBytes(n).toString('hex'),clamp=(n,a,b)=>Math.max(a,Math.min(b,Number.isFinite(n)?n:0));
const phase=(r,now)=>r.phase==='race'?(now<r.starts?'countdown':now>=r.starts+duration*1000+3000?'finished':'race'):r.phase;
const nameList=['Александр','Мария','Игорь','Анна','Максим','Елена'],genders=['m','f','sportm','sportf','clown','space'];
const eq=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||Buffer.byteLength(a)!==Buffer.byteLength(b))return false;return timingSafeEqual(Buffer.from(a),Buffer.from(b))};
const auth=(r,b)=>eq(b.secret,r.secret);
const commonHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(self), microphone=(self)'};
const send=(res,status,data,type='application/json; charset=utf-8')=>{res.writeHead(status,{...commonHeaders,'Content-Type':type});res.end(type.startsWith('application/json')?JSON.stringify(data):data)};
const fail=(msg,status=400)=>Object.assign(new Error(msg),{status});
function clean(){const now=Date.now();for(const [id,r] of rooms)if(now-r.touched>lifetime)rooms.delete(id)}
setInterval(clean,60000).unref();
function scores(r,now){if(r.phase==='race'){let t=clamp((now-r.starts)/1000/duration,0,1);for(const p of r.players.values())if(p.demo)p.score=Math.max(p.score,clamp(t*(73+(p.demoIndex*17)%32)+(Math.sin(t*7+p.demoIndex)-Math.sin(p.demoIndex))*4,0,100))}}
function publicPlayer(p,now){const {id,name,gender,ready,demo,score,signalAt=0,signalLevel=0}=p;return {id,name,gender,ready,demo,score,signalAt,signalLevel,speed:demo?.8:now-signalAt<1200?signalLevel:0,has_photo:!!p.photo}}
function state(r,b,now){scores(r,now);const ps=[...r.players.values()].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));const info={room:r.id,phase:phase(r,now),starts:r.starts,duration,round:r.round,mode:'all',now,version:'dedicated-12',online:true,routes:1,total:ps.length,capacity,readyCount:ps.filter(p=>p.ready).length};if(auth(r,b))return {...info,players:ps.map(p=>publicPlayer(p,now))};const p=r.players.get(b.id);if(p&&eq(b.token,p.token))return {...info,players:[publicPlayer(p,now)],rank:ps.indexOf(p)+1};return {...info,players:[],rank:null}}
function handle(path,b){const now=Date.now();if(path==='create'){clean();if(rooms.size>=100)throw fail('Сервер занят',503);const r={id:uid(12),secret:uid(),touched:now,phase:'lobby',starts:0,round:0,players:new Map(),joins:new Map()};rooms.set(r.id,r);return {room:r.id,secret:r.secret}}
const r=rooms.get(b.room);if(!r)throw fail('Комната не найдена',404);const ph=phase(r,now);
if(path==='state')return state(r,b,now);
if(path==='join'){if(!/^[a-f0-9]{32}$/.test(b.joinId||''))throw fail('Неверный код участника');const existing=r.players.get(r.joins.get(b.joinId));if(existing)return {id:existing.id,token:existing.token};if(ph!=='lobby')throw fail('Регистрация закрыта');if(r.players.size>=capacity)throw fail('Все места заняты');const name=String(b.name||'').trim().slice(0,28),photo=String(b.photo||'');if(!name||!genders.includes(b.gender)||photo.length>50000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo))throw fail('Проверь имя и фото');const p={id:uid(),token:uid(),name,gender:b.gender,photo,ready:0,score:0,demo:0,seq:0};r.players.set(p.id,p);r.joins.set(b.joinId,p.id);r.touched=now;return {id:p.id,token:p.token}}
if(['probe','voice-test','ready','progress'].includes(path)){const p=r.players.get(b.id);if(!p||p.demo||!eq(b.token,p.token))throw fail('Участник не найден',403);p.ready=1;r.touched=now;
 if(path==='progress'&&Number(b.round)===r.round){const seq=Number(b.seq)||0,v=clamp(Number(b.level),0,1),end=r.starts+duration*1000;
  if(r.phase==='race'&&now>=r.starts&&now<=end+3000){p.score=Math.max(p.score,Math.min(100,clamp(Number(b.energy),0,clamp((now-r.starts)/1000,0,duration))*100/32));}
  if(seq>p.seq&&['lobby','countdown','race'].includes(ph)){p.seq=seq;p.signalAt=now;p.signalLevel=ph==='race'&&now>=end?0:v}
 }else if(path==='voice-test'&&ph==='lobby'){p.signalAt=now;p.signalLevel=clamp(Number(b.level),0,1)}
 return {ok:true,version:'dedicated-12',round:r.round,serverAt:now,level:p.signalLevel||0,state:state(r,b,now)}
}
if(!auth(r,b))throw fail('Только ведущий',403);r.touched=now;
if(path==='start'){if(!r.players.size||['countdown','race'].includes(ph))throw fail('Нельзя начать забег');for(const p of r.players.values())Object.assign(p,{score:0,seq:0,signalAt:0,signalLevel:0});r.phase='race';r.starts=now+3000;r.round++}
else if(path==='reset'){r.phase='lobby';r.starts=0;for(const p of r.players.values())Object.assign(p,{score:0,seq:0,signalAt:0,signalLevel:0})}
else if(path==='finish'){scores(r,now);r.phase='finished'}
else if(path==='demo'){if(ph!=='lobby'||r.players.size>=capacity)throw fail('Регистрация закрыта или все места заняты');const i=[...r.players.values()].filter(p=>p.demo).length,id=uid();r.players.set(id,{id,name:nameList[i%nameList.length]+' '+(i+1),gender:genders[i%6],demo:1,demoIndex:i,ready:1,score:0,seq:0})}
else if(path==='remove'){r.players.delete(b.id);for(const [j,id] of r.joins)if(id===b.id)r.joins.delete(j)}
else if(path==='close'){rooms.delete(r.id);return {ok:true}}
else throw fail('Неизвестная команда',404);
return {ok:true,state:state(r,b,now)}
}
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');const path=url.pathname;
 if(path==='/'||path==='/index.html'){return send(res,200,html,'text/html; charset=utf-8')}
 if(path==='/health')return send(res,200,{ok:true});
 if(path==='/photo'){const r=rooms.get(url.searchParams.get('room'));if(!r||!eq(url.searchParams.get('secret'),r.secret))throw fail('Нет доступа',403);const p=r.players.get(url.searchParams.get('id'));if(!p?.photo)throw fail('Фото не найдено',404);return send(res,200,Buffer.from(p.photo.split(',')[1],'base64'),'image/jpeg')}
 if(!path.startsWith('/api/')||req.method!=='POST')throw fail('Не найдено',404);
 const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>70000)throw fail('Слишком большой запрос',413);chunks.push(chunk)}
 let b;try{b=JSON.parse(Buffer.concat(chunks).toString())}catch{throw fail('Некорректный запрос')}
 if(!b||typeof b!=='object'||Array.isArray(b))throw fail('Некорректный запрос');
 return send(res,200,handle(path.slice(5),b))
 }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Временная ошибка сервера'});else res.end()}
});
server.requestTimeout=8000;server.headersTimeout=5000;
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('BO RACE dedicated ready'));
