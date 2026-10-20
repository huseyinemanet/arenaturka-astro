import {db} from './db.mjs';
import {retryDatabaseWrite} from './database-admission.mjs';
// Use for multi-statement operations which do not own a transaction already.
export function writeDatabase(callback,options){
 if(callback.constructor.name==='AsyncFunction')return Promise.reject(new Error('Database transactions must be synchronous'));
 return retryDatabaseWrite(()=>{
 db.exec('BEGIN IMMEDIATE');
 try{
  const result=callback();
  if(result&&typeof result.then==='function'){void result.catch(()=>{});throw new Error('Database transactions must be synchronous');}
  db.exec(result?.error?'ROLLBACK':'COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
},options);}
