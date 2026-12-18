import os, math, time, itertools, json
from pathlib import Path
from aiohttp import web
clients={}
ids=itertools.count(1)
caps=dict(ducks=1,fish=1,carousel=8,ferris=32,fortune=1,hammer=1,train=4)
toy_names=['Мишка','Зайка','Котёнок','Дракончик']
async def send(sock,**msg):
    if not sock.closed:
        try: await sock.send_json(msg)
        except ConnectionError: pass
async def broadcast(skip=None,**msg):
    for sock,_ in list(clients.values()):
        if sock!=skip: await send(sock,**msg)
async def home(req):
    if req.headers.get('Upgrade','').lower()!='websocket':
        return web.FileResponse(Path(__file__).with_name('Park_04.html'))
    if req.headers.get('Origin','').split('://')[-1]!=req.host:
        raise web.HTTPForbidden()
    ws=web.WebSocketResponse(heartbeat=20,max_msg_size=65536)
    await ws.prepare(req)
    uid=next(ids)
    p=dict(id=uid,name='Гость',x=15,y=15,angle=0,eye=.5,ride=None,seat=None,since=0,voice=False,color=['#ea5473','#38afbb','#745ce2','#cc8934'][uid%4])
    clients[uid]=ws,p
    try:
        await send(ws,type='welcome',id=uid,players=[q for _,q in clients.values()],park=4,clock=time.time())
        await broadcast(ws,type='join',player=p)
        async for message in ws:
            if message.type!=web.WSMsgType.TEXT: break
            try: m=json.loads(message.data)
            except ValueError: continue
            if not isinstance(m,dict): continue
            k=m.get('type')
            if k=='clock': await send(ws,type=k,clock=time.time(),echo=m.get('echo'))
            elif k=='name':
                p['name']=str(m.get('name',''))[:20] or 'Гость'
                look=m.get('look')
                if isinstance(look,list) and len(look)==6 and all(type(n)==int and 0<=n<6 for n in look):p['look']=look
                await broadcast(ws,type='rename',id=uid,name=p['name'],look=p.get('look'))
            elif k=='pos':
                for key in ('x','y','eye','angle'):
                    v=m.get(key)
                    if type(v) in (float,int) and abs(v)<1e7:p[key]=v
                toy=m.get('toy')
                p['toy']=toy if type(toy)==int and 0<=toy<len(toy_names) else None
                await broadcast(ws,type=k,**p)
            elif k=='board':
                ride=m.get('ride')
                if not isinstance(ride,str) or ride not in caps or p['ride']:continue
                riders={q['seat']:q for _,q in clients.values() if q['ride']==ride}
                seat=next((i for i in range(caps[ride]) if i not in riders),None)
                if seat is None:
                    await send(ws,type='busy',ride=ride)
                    continue
                since=next(iter(riders.values()))['since'] if riders else time.time()
                p.update(ride=ride,seat=seat,since=since)
                await broadcast(type='boarding',id=uid,ride=ride,seat=seat,since=since)
            elif k=='off':
                p.update(ride=None,seat=None,since=0)
                await broadcast(ws,type='boarding',id=uid,ride=None,seat=None,since=0)
            elif k=='voice-state':
                p['voice']=bool(m.get('enabled'))
                await broadcast(ws,type=k,id=uid,enabled=p['voice'])
            elif k in ('rtc-offer','rtc-answer','rtc-ice'):
                to=m.get('to')
                if type(to)==int and to!=uid and to in clients:
                    m['from']=uid
                    await send(clients[to][0],**m)
            elif k=='gift':
                to=m.get('to');toy=m.get('toy')
                target=clients.get(to) if type(to)==int else None
                if not target or type(toy)!=int or not 0<=toy<len(toy_names):
                    await send(ws,type='gift-failed',text='Не получилось подарить')
                else:
                    q=target[1]
                    dist=math.hypot(q['x']-p['x'],q['y']-p['y'],(q.get('eye') or .5)-(p.get('eye') or .5))
                    if dist>=2.5:
                        await send(ws,type='gift-failed',text='Подойди вплотную к '+q['name'])
                    else:
                        p['toy']=None;q['toy']=toy
                        await send(target[0],type='gift',from_id=uid,name=p['name'],toy=toy)
                        await send(ws,type='gift-sent',name=q['name'],toy=toy)
                        await broadcast(type='chat',name='🎁',id=0,text=p['name']+' подарил(а) '+q['name']+' игрушку: '+toy_names[toy])
            elif k in ('chat','scream'):
                await broadcast(ws,type=k,name=p['name'],id=uid,text=str(m.get('text',''))[:500])
    finally:
        clients.pop(uid,None)
        await broadcast(type='leave',id=uid)
    return ws
app=web.Application()
app.router.add_get('/',home)
web.run_app(app,port=int(os.getenv('PORT','8787')))
