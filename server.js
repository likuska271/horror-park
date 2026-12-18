const http=require('http'),fs=require('fs'),path=require('path');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;
const server=http.createServer((req,res)=>{
  if(req.url==='/health'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end('ok');}
  if(req.url==='/'||req.url==='/index.html'){
    fs.readFile(path.join(__dirname,'index.html'),(e,d)=>{
      if(e){res.writeHead(500);return res.end('no index');}
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(d);
    });return;
  }
  res.writeHead(404);res.end('not found');
});
const wss=new WebSocketServer({server});
let nextId=1;const players=new Map();
function broadcast(obj,except){
  const s=JSON.stringify(obj);
  for(const [id,p] of players){if(id!==except&&p.ws.readyState===1)p.ws.send(s);}
}
wss.on('connection',ws=>{
  const id=nextId++;
  const p={id,ws,name:'Гость'+id,x:14.5,y:14.5,angle:0,color:'#'+Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0')};
  players.set(id,p);
  ws.send(JSON.stringify({type:'welcome',id,
    players:[...players.values()].map(q=>({id:q.id,name:q.name,x:q.x,y:q.y,angle:q.angle,color:q.color}))}));
  broadcast({type:'join',player:{id,name:p.name,x:p.x,y:p.y,angle:0,color:p.color}},id);
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw);}catch(e){return;}
    if(m.type==='name'){p.name=String(m.name||p.name).slice(0,20);broadcast({type:'rename',id,name:p.name});}
    else if(m.type==='pos'){
      p.x=+m.x||p.x;p.y=+m.y||p.y;p.angle=+m.angle||0;p.eye=+m.eye||.5;p.ride=m.ride||null;
      broadcast({type:'pos',id,x:p.x,y:p.y,angle:p.angle,eye:p.eye,ride:p.ride},id);
    }
    else if(m.type==='chat'){
      const text=String(m.text||'').slice(0,200);if(!text)return;
      broadcast({type:'chat',id,name:p.name,text});
    }
    else if(m.type==='scream'){broadcast({type:'scream',id,name:p.name},id);}
  });
  ws.on('close',()=>{players.delete(id);broadcast({type:'leave',id});});
});
server.listen(PORT,()=>console.log('horror-park on '+PORT));
