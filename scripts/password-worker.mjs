import {computePassword} from '../src/lib/password-compute.mjs';
process.on('disconnect',()=>process.exit(0));
process.on('message',message=>{
 if(!message||typeof message.id!=='string')return;
 try{
  if(Date.now()>=message.deadline){process.send?.({id:message.id,error:'timeout'});return;}
  const value=computePassword(message.operation,message.payload);
  process.send?.({id:message.id,value});
 }catch{process.send?.({id:message.id,error:'invalid-input'});}
 // No request data is retained in a worker queue or written to stdout/stderr.
});
process.send?.({ready:true});
