(()=>{
document.querySelectorAll('.public-comment-form').forEach(form=>form.addEventListener('submit',async event=>{
 event.preventDefault();const button=form.querySelector('button[type="submit"]'),feedback=form.querySelector('.comment-feedback');if(button.disabled)return;
 button.disabled=true;button.textContent='Gönderiliyor…';feedback.textContent='';
 try{const response=await fetch(form.action,{method:'POST',body:new FormData(form),headers:{Accept:'application/json'}}),data=await response.json();feedback.textContent=data.message;if(response.ok){form.querySelector('textarea').value='';form.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));feedback.dataset.success='true';if(data.accepted===true)document.dispatchEvent(new CustomEvent('arena:comment-success',{detail:{postId:Number(form.elements.post_id.value)}}));}else delete feedback.dataset.success;}
 catch{feedback.textContent='Yorum gönderilemedi. Bağlantını kontrol edip yeniden deneyebilirsin.';}
 finally{button.disabled=false;button.textContent='Yorumu gönder';feedback.focus();}
}));
})();
