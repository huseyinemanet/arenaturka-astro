import test from 'node:test';
import assert from 'node:assert/strict';
import {setAdminFeedback} from '../src/lib/admin-feedback';
test('Async feedback resets urgency, busy state and hidden state across retry transitions',()=>{
 const attributes=new Map<string,string>(),description={textContent:''};
 const element={dataset:{tone:''},hidden:true,querySelector:()=>description,setAttribute:(key:string,value:string)=>attributes.set(key,value),removeAttribute:(key:string)=>attributes.delete(key)} as unknown as HTMLElement;
 setAdminFeedback(element,'Yükleniyor…','loading');assert.equal(attributes.get('aria-busy'),'true');assert.equal(attributes.get('role'),'status');assert.equal(element.hidden,false);
 setAdminFeedback(element,'<script>örnek</script>','error');assert.equal(description.textContent,'<script>örnek</script>');assert.equal(attributes.get('role'),'alert');assert.equal(attributes.has('aria-busy'),false);
 setAdminFeedback(element,'Yeniden yükleniyor…','loading');assert.equal(attributes.get('role'),'status');
 setAdminFeedback(element,'');assert.equal(element.hidden,true);assert.equal(attributes.has('aria-busy'),false);
});
