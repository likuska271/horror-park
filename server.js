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
const wss=new WebSocketServer({server,maxPayload:128*1024});
let nextId=1;const players=new Map();
function broadcast(obj,except){
  const s=JSON.stringify(obj);
  for(const [id,p] of players){if(id!==except&&p.ws.readyState===1)p.ws.send(s);}
}
wss.on('connection',ws=>{
  const id=nextId++;
  const p={id,ws,name:'Гость'+id,x:14.5,y:14.5,angle:0,eye:.5,ride:null,voice:false,color:'#'+Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0')};
  players.set(id,p);
  ws.send(JSON.stringify({type:'welcome',id,
    players:[...players.values()].map(q=>({id:q.id,name:q.name,x:q.x,y:q.y,angle:q.angle,eye:q.eye,ride:q.ride,voice:!!q.voice,color:q.color}))}));
  broadcast({type:'join',player:{id,name:p.name,x:p.x,y:p.y,angle:0,eye:p.eye,ride:p.ride,voice:false,color:p.color}},id);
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
    else if(m.type==='voice-state'){
      p.voice=!!m.enabled;
      broadcast({type:'voice-state',id,enabled:p.voice},id);
    }
    else if(m.type==='rtc-offer'||m.type==='rtc-answer'||m.type==='rtc-ice'){
      // WebRTC-сигналинг: сервер только пересылает сообщение конкретному игроку по id,
      // сам голос идёт напрямую между браузерами (peer-to-peer).
      const target=players.get(Number(m.to));
      if(!target||target.id===id||target.ws.readyState!==1)return;
      if(m.type==='rtc-ice'){
        let candidate=null;
        if(m.candidate&&typeof m.candidate==='object'&&typeof m.candidate.candidate==='string'
          &&m.candidate.candidate.length<=4096){
          candidate={candidate:m.candidate.candidate,
            sdpMid:typeof m.candidate.sdpMid==='string'?m.candidate.sdpMid.slice(0,64):null,
            sdpMLineIndex:Number.isInteger(m.candidate.sdpMLineIndex)?m.candidate.sdpMLineIndex:null,
            usernameFragment:typeof m.candidate.usernameFragment==='string'
              ?m.candidate.usernameFragment.slice(0,128):null};
        }else if(m.candidate!==null)return;
        target.ws.send(JSON.stringify({type:m.type,from:id,candidate}));
      }else{
        const d=m.description,want=m.type==='rtc-offer'?'offer':'answer';
        if(!d||d.type!==want||typeof d.sdp!=='string'||d.sdp.length>65536)return;
        target.ws.send(JSON.stringify({type:m.type,from:id,description:{type:d.type,sdp:d.sdp}}));
      }
    }
  });
  ws.on('close',()=>{players.delete(id);broadcast({type:'leave',id});});
});
server.listen(PORT,()=>console.log('horror-park on '+PORT));
