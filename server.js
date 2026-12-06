const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=+process.env.PORT||3000,DIR=process.env.DATA_DIR||path.join(__dirname,'data');
const ADMIN=process.env.ADMIN_PASSWORD||'',KEY=process.env.API_KEY||'';
const CFG={ip:process.env.SERVER_IP||'wexussmp.mangoohost.live',name:process.env.SERVER_NAME||'WexusSMP',discord:process.env.DISCORD_URL||'',
 money:process.env.PARA_ADI||'Bakiye',crystal:process.env.KRISTAL_ADI||'Kristal'};
const NAME=/^[A-Za-z0-9_]{3,16}$/,UUID=/^[0-9a-fA-F-]{32,36}$/;
fs.mkdirSync(DIR,{recursive:true});
const DB=path.join(DIR,'db.json');let db;
try{db=JSON.parse(fs.readFileSync(DB,'utf8'))}catch{
 let p=[];try{p=JSON.parse(fs.readFileSync(path.join(__dirname,'products.json'),'utf8'))}catch{}
 db={products:p.map((x,i)=>({id:i+1,...x})),orders:[],players:{},sessions:{},n:100,pn:p.length+1};
}
let dirty=0;const save=()=>{const t=DB+'.tmp';fs.writeFileSync(t,JSON.stringify(db));fs.renameSync(t,DB);dirty=0};
const sha=s=>crypto.createHash('sha256').update(String(s)).digest();
const eq=(a,b)=>!!a&&!!b&&crypto.timingSafeEqual(sha(a),sha(b));
const send=(res,c,b,t='application/json')=>{res.writeHead(c,{'Content-Type':t+'; charset=utf-8','Cache-Control':'no-store'});res.end(typeof b==='string'?b:JSON.stringify(b))};
const raw=req=>new Promise((ok,no)=>{let s='';req.on('data',d=>{s+=d;if(s.length>200000){no(new Error('big'));req.destroy()}});req.on('end',()=>ok(s))});
const body=async req=>{try{return JSON.parse(await raw(req)||'{}')}catch{return {}}};
const hits=new Map();
const lim=(k,max)=>{const n=Date.now(),a=(hits.get(k)||[]).filter(t=>n-t<60000);a.push(n);hits.set(k,a);return a.length>max};
const str=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const num=v=>Math.max(0,Math.min(1e9,+v||0));
const codes=new Map(),online=p=>!!p&&Date.now()-p.seen<30000;
const authed=req=>{const s=db.sessions[(req.headers.authorization||'').replace('Bearer ','')];return s&&s.exp>Date.now()?s:null};
setInterval(()=>{const n=Date.now();let ch=0;
 for(const o of db.orders)if(o.status==='isleniyor'&&n-o.claimed>120000){o.status='belirsiz';o.msg='Sonuç alınamadı, yetkiliye yaz.';ch=1}
 for(const [k,v] of codes)if(v.exp<n)codes.delete(k);
 for(const k in db.sessions)if(db.sessions[k].exp<n){delete db.sessions[k];ch=1}
 for(const [k,v] of hits)if(!v.length||n-v[v.length-1]>60000)hits.delete(k);
 if(ch||dirty)save()},30000);
http.createServer(async(req,res)=>{try{
 const p=new URL(req.url,'http://x').pathname,m=req.method;
 const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
 if(p==='/api/config')return send(res,200,CFG);
 if(p==='/api/products')return send(res,200,db.products.map(({id,name,desc,money,crystal})=>({id,name,desc,money,crystal})));
 if(p==='/api/login'&&m==='POST'){
  if(lim('l'+ip,10)||lim('global',120))return send(res,429,{error:'Çok fazla deneme, biraz bekle.'});
  const c=str((await body(req)).code,6),e=codes.get(c);
  if(!e||e.exp<Date.now())return send(res,400,{error:'Kod yanlış veya süresi dolmuş.'});
  codes.delete(c);const t=crypto.randomBytes(24).toString('hex');
  db.sessions[t]={player:e.player,uuid:e.uuid,exp:Date.now()+7*864e5};save();return send(res,200,{ok:true,token:t});
 }
 if(p==='/api/logout'&&m==='POST'){delete db.sessions[(req.headers.authorization||'').replace('Bearer ','')];save();return send(res,200,{ok:true})}
 if(p==='/api/me'){const s=authed(req);if(!s)return send(res,401,{error:'giris'});
  const pl=db.players[s.player.toLowerCase()]||{};
  return send(res,200,{player:s.player,uuid:s.uuid,online:online(pl),bal:pl.bal||0,cry:pl.cry||0,extra:pl.extra||{},
   orders:db.orders.filter(o=>o.player===s.player).slice(-10).reverse().map(({id,product,money,crystal,status,msg,time})=>({id,product,money,crystal,status,msg,time}))})}
 if(p==='/api/order'&&m==='POST'){
  const s=authed(req);if(!s)return send(res,401,{error:'Önce giriş yapmalısın.'});
  if(lim('o'+s.player,6))return send(res,429,{error:'Çok hızlısın, biraz bekle.'});
  const ob=await body(req),pr=db.products.find(x=>x.id===+ob.product),pl=db.players[s.player.toLowerCase()];
  if(!pr)return send(res,400,{error:'Ürün bulunamadı.'});
  if(!online(pl))return send(res,400,{error:'Satın almak için oyunda olmalısın.'});
  if(db.orders.some(o=>o.player===s.player&&(o.status==='bekliyor'||o.status==='isleniyor')))return send(res,400,{error:'Önceki siparişin işleniyor, bekle.'});
  if((pl.bal||0)<pr.money)return send(res,400,{error:'Yetersiz '+CFG.money.toLowerCase()+'.'});
  if((pl.cry||0)<pr.crystal)return send(res,400,{error:'Yetersiz '+CFG.crystal.toLowerCase()+'.'});
  const o={id:db.n++,product:pr.name,money:pr.money,crystal:pr.crystal,player:s.player,uuid:s.uuid,command:pr.command,status:'bekliyor',msg:'',time:Date.now()};
  db.orders.push(o);save();return send(res,200,{ok:true,id:o.id});
 }
 if(p.startsWith('/api/plugin/')){
  if(!eq(req.headers['x-key'],KEY))return send(res,401,{error:'key'});
  if(p==='/api/plugin/code'&&m==='POST'){const b=await body(req),c=str(b.code,6),n=str(b.player,16),u=str(b.uuid,36);
   if(!/^\d{6}$/.test(c)||!NAME.test(n)||!UUID.test(u))return send(res,400,{error:'bad'});
   for(const [k,v] of codes)if(v.player===n)codes.delete(k);
   codes.set(c,{player:n,uuid:u,exp:Date.now()+300000});return send(res,200,{ok:true})}
  if(p==='/api/plugin/stats'&&m==='POST'){
   for(const line of (await raw(req)).split('\n')){const f=line.split('|');if(f.length<4||!NAME.test(f[0]))continue;
    const extra={};(f[4]||'').split('\t').forEach(kv=>{const i=kv.indexOf('=');if(i>0)extra[kv.slice(0,i).slice(0,30)]=kv.slice(i+1).slice(0,60)});
    db.players[f[0].toLowerCase()]={name:f[0],uuid:f[1],bal:num(f[2]),cry:num(f[3]),extra,seen:Date.now()}}
   dirty=1;return send(res,200,{ok:true})}
  if(p==='/api/plugin/pending')return send(res,200,db.orders.filter(o=>o.status==='bekliyor'&&NAME.test(o.player))
   .map(o=>[o.id,o.player,o.uuid,o.money,o.crystal,o.command.split('%oyuncu%').join(o.player)].join('|')).join('\n'),'text/plain');
  if(p==='/api/plugin/claim'&&m==='POST'){const cb=await body(req),o=db.orders.find(o=>o.id===+cb.id);
   if(!o||o.status!=='bekliyor')return send(res,409,'no','text/plain');o.status='isleniyor';o.claimed=Date.now();save();return send(res,200,'ok','text/plain')}
  if(p==='/api/plugin/result'&&m==='POST'){const b=await body(req),o=db.orders.find(o=>o.id===+b.id);
   if(o&&o.status==='isleniyor'){o.status=b.ok?'verildi':'basarisiz';o.msg=str(b.msg,120);save()}return send(res,200,{ok:true})}
 }
 if(p.startsWith('/api/admin/')){
  if(!ADMIN||!eq(req.headers['x-admin'],ADMIN))return send(res,401,{error:'Şifre yanlış.'});
  if(p==='/api/admin/data')return send(res,200,{products:db.products,orders:db.orders.slice(-200).reverse()});
  const b=await body(req);
  if(p==='/api/admin/product'&&m==='POST'){
   const name=str(b.name,40),cmd=str(b.command,300).replace(/^\/+/,'');
   if(!name||!cmd||/[\r\n|]/.test(cmd))return send(res,400,{error:'İsim ve komut gerekli ("|" ve satır sonu olamaz).'});
   db.products.push({id:db.pn++,name,desc:str(b.desc,200),money:num(b.money),crystal:num(b.crystal),command:cmd});save();return send(res,200,{ok:true});
  }
  if(p==='/api/admin/product/delete'){db.products=db.products.filter(x=>x.id!==+b.id);save();return send(res,200,{ok:true})}
 }
 const f={'/':'index.html','/admin':'admin.html'}[p];
 if(f)return send(res,200,fs.readFileSync(path.join(__dirname,'public',f),'utf8'),'text/html');
 send(res,404,{error:'yok'});
}catch(e){send(res,500,{error:'hata'})}}).listen(PORT,()=>console.log('WexusSMP store listening on',PORT));