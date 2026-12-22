import {encodeLibrary,decodeLibrary} from './library-records.js';
export async function callLibrary(action,input={}) {
 const response=await fetch('/api/library/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Newsdesk-Library':'1'},body:JSON.stringify(input)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error);
 return result;
}
export const library={
 state:{}, meta:{}, committed:new Map(), next:null, running:null, timer:0, phase:'saved', error:'',
 adopt(meta){this.meta=meta;this.committed=new Map(meta.rows);this.state=decodeLibrary(this.committed);delete meta.rows;},
 notify(phase,error=''){this.phase=phase;this.error=error;window.dispatchEvent(new Event('library-status'));},
 queue(snapshot){if(this.restoring)return;this.next=snapshot;if(!this.error)this.notify('librarySaving');clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush().catch(()=>{}),160);},
 schedule(work){
  const task=(this.running||Promise.resolve()).catch(()=>{}).then(work);
  this.running=task;
  const clear=()=>{if(this.running===task)this.running=null;};
  task.then(clear,clear);
  return task;
 },
 flush(){
  clearTimeout(this.timer);
  return this.schedule(()=>this.drain());
 },
 async drain(){
  while(this.next){
   const snapshot=this.next;this.next=null;
   try{
    const rows=encodeLibrary(snapshot()),set=[...rows].filter(([k,v])=>v!==this.committed.get(k)),remove=[...this.committed.keys()].filter(k=>!rows.has(k));
    if(set.length||remove.length){
     this.meta=await callLibrary('save',{revision:this.meta.revision,stamp:this.meta.stamp,set,remove});
     this.committed=rows;
    }
   }catch(error){this.next ||= snapshot;this.notify('unsaved',error.message);throw error;}
  }
  this.notify('saved');
 },
 manage(action,input={}){
  return this.schedule(async()=>{
   await this.drain();
   this.meta={...this.meta,...await callLibrary(action,{revision:this.meta.revision,stamp:this.meta.stamp,...input})};
   if(action==='restore'){this.restoring=true;this.next=null;clearTimeout(this.timer);}
   window.dispatchEvent(new Event('library-status'));
  });
 }
};

// Checked web articles are disposable browser data. Keep them out of the
// shared library, its backups and the autosave path.
export const researchBodyLifetime=7*24*60*60*1000;
export function researchBodyStore(rows=[],commit=()=>{}){
 const entries=new Map();
 let chars=0;
 function put(key,body,loading=false){
  const removed=[];
  function remove(id){
   chars-=entries.get(id).text.length;
   entries.delete(id);removed.push(id);
  }
  if(entries.has(key))remove(key);
  entries.set(key,body);chars+=body.text.length;
  while(entries.size>300||chars>16_000_000)remove(entries.keys().next().value);
  if(!loading||removed.length)commit(key,loading?null:entries.get(key),removed);
 }
 for(const {key,body} of rows.sort((a,b)=>a.checkedAt-b.checkedAt)){
  if(typeof body?.text==='string'&&body.text.trim())put(key,body,true);
 }
 return {get:key=>entries.get(key),set:put};
}
export async function openResearchBodyStore(file){
 try{
  if(!file||typeof indexedDB==='undefined')return researchBodyStore();
  const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('newsdesk-article-checks',1);
   request.onupgradeneeded=()=>{
    const store=request.result.createObjectStore('articles',{keyPath:['file','key']});
    store.createIndex('file','file');
    store.createIndex('checkedAt','checkedAt');
   };
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
   request.onblocked=()=>reject(new Error('Article cache unavailable'));
  });
  db.onversionchange=()=>db.close();
  const rows=await new Promise((resolve,reject)=>{
   const tx=db.transaction('articles','readwrite'),store=tx.objectStore('articles');
   const expired=store.index('checkedAt').openKeyCursor(IDBKeyRange.upperBound(Date.now()-researchBodyLifetime));
   expired.onsuccess=()=>{
    const cursor=expired.result;
    if(cursor){store.delete(cursor.primaryKey);cursor.continue();return;}
    const read=store.index('file').getAll(file);
    read.onsuccess=()=>resolve(read.result);
   };
   tx.onabort=()=>reject(tx.error);
  });
  return researchBodyStore(rows,(key,body,removed)=>{
   try{
    const tx=db.transaction('articles','readwrite'),store=tx.objectStore('articles');
    for(const id of removed)store.delete([file,id]);
    if(body)store.put({file,key,body,checkedAt:body.checkedAt});
    tx.onabort=()=>db.close();
   }catch{/* Private mode or exhausted storage still allows in-memory checks. */}
  });
 }catch{return researchBodyStore();}
}
