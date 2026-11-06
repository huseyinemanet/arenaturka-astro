// Test-only preload. Never imported by the production entrypoint.
import http from 'node:http';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {basename} from 'node:path';
import {PerformanceObserver,monitorEventLoopDelay} from 'node:perf_hooks';
if(process.env.ARENA_CAPACITY_OBSERVER==='1'){
 const network={connections:0,requests:0,finished:0,unfinishedClose:0,socketTimeout:0,clientError:0,socketError:0};let config={};
 const create=http.createServer;
 http.createServer=function(...args){const server=create.apply(this,args),emit=server.emit;server.emit=function(event,...values){if(event==='clientError')network.clientError++;return emit.call(this,event,...values);};
  server.on('connection',socket=>{network.connections++;const emit=socket.emit;socket.emit=function(event,...values){if(event==='timeout')network.socketTimeout++;if(event==='error')network.socketError++;return emit.call(this,event,...values);};});
  server.on('request',(_request,response)=>{network.requests++;response.once('finish',()=>network.finished++);response.once('close',()=>{if(!response.writableFinished)network.unfinishedClose++;});});
  server.on('listening',()=>{config={timeout:server.timeout,requestTimeout:server.requestTimeout,headersTimeout:server.headersTimeout,keepAliveTimeout:server.keepAliveTimeout};});return server;
 };
 const spawn=cp.spawn;cp.spawn=function(command,args=[],options={}){if(command===process.execPath&&!args.some(x=>String(x).includes('capacity-observer')))args=['--import',new URL('./capacity-observer.mjs',import.meta.url).pathname,...args];return spawn.call(this,command,args,{...options,env:{...(options.env||process.env),ARENA_CAPACITY_OBSERVER:'1'}});};syncBuiltinESMExports();
 const delay=monitorEventLoopDelay({resolution:10});delay.enable();let phase='',gc={count:0,ms:0,maxMs:0},maxRss=0,maxHeap=0,maxCgroup=0;
 new PerformanceObserver(list=>{for(const entry of list.getEntries()){gc.count++;gc.ms+=entry.duration;gc.maxMs=Math.max(gc.maxMs,entry.duration);}}).observe({entryTypes:['gc']});
 const parse=s=>Object.fromEntries(s.trim().split('\n').map(line=>{const [k,v]=line.split(/\s+/);return[k,Number(v)];}));
 const tick=()=>{try{const next=readFileSync('/data/capacity-phase','utf8').trim();if(next!==phase){phase=next;gc={count:0,ms:0,maxMs:0};maxRss=maxHeap=maxCgroup=0;delay.reset();}const memory=process.memoryUsage(),current=Number(readFileSync('/sys/fs/cgroup/memory.current'));maxRss=Math.max(maxRss,memory.rss);maxHeap=Math.max(maxHeap,memory.heapUsed);maxCgroup=Math.max(maxCgroup,current);
  const value={role:basename(process.argv[1]||'node'),phase,updatedAt:Date.now(),memory,maxRss,maxHeap,gc,eventLoop:{p95Ms:delay.percentile(95)/1e6,p99Ms:delay.percentile(99)/1e6,maxMs:delay.max/1e6},cpu:process.cpuUsage(),network:{...network},server:config,cgroup:{current,phaseSamplePeak:maxCgroup,kernelPeak:Number(readFileSync('/sys/fs/cgroup/memory.peak')),events:parse(readFileSync('/sys/fs/cgroup/memory.events','utf8')),stat:parse(readFileSync('/sys/fs/cgroup/memory.stat','utf8')),swapCurrent:Number(readFileSync('/sys/fs/cgroup/memory.swap.current'))}};
  const file='/data/capacity-observer-'+process.pid+'.json';writeFileSync(file+'.tmp',JSON.stringify(value));renameSync(file+'.tmp',file);
 }catch{}};
 setInterval(tick,100).unref();
}
