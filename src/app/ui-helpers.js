  function todayLocal() { const now=new Date(); return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10); }
  function formatKrw(value) { return formatCurrencyAmount(value,'krw'); }
  function formatUsd(value) { return formatCurrencyAmount(value,'usd'); }
  function iconSvg(name) { return '<span class="button-icon" aria-hidden="true"><svg viewBox="0 0 24 24">' + (ICONS[name] || ICONS.plus) + '</svg></span>'; }
  function decorateButtonIcons(root=document) {
    root.querySelectorAll('button[data-icon]').forEach(button => {
      if (!button.querySelector('.button-icon')) button.insertAdjacentHTML('afterbegin', iconSvg(button.dataset.icon));
    });
  }


  function focusAndSelect(element,{preventScroll=false}={}){element?.focus(preventScroll?{preventScroll:true}:undefined);const selection=window.getSelection();if(!selection||!element)return;const range=document.createRange();range.selectNodeContents(element);selection.removeAllRanges();selection.addRange(range);}
  function insertPlainText(target,text){
    try{if(typeof document.execCommand==='function'&&document.execCommand('insertText',false,text))return;}catch(error){console.debug('기본 텍스트 삽입을 사용할 수 없습니다.',error);}
    const selection=window.getSelection(),range=selection?.rangeCount?selection.getRangeAt(0):document.createRange();
    if(!target.contains(range.commonAncestorContainer)){range.selectNodeContents(target);range.collapse(false);}
    range.deleteContents();const node=document.createTextNode(text);range.insertNode(node);range.setStartAfter(node);range.collapse(true);
    selection?.removeAllRanges();selection?.addRange(range);
    const inputEvent=typeof InputEvent==='function'?new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}):new Event('input',{bubbles:true});
    target.dispatchEvent(inputEvent);
  }








function showDraftStorageWarning(kind='') {
    let warning=$('#draftStorageWarning');
    if(!warning){warning=document.createElement('span');warning.id='draftStorageWarning';warning.className='chip';warning.setAttribute('role','alert');$('#status').after(warning);}
    warning.hidden=!kind;
    warning.textContent=kind==='delete'?'초안 삭제 실패 · 저장 공간을 확인한 뒤 다시 시도해 주세요.':kind==='read'?'브라우저 초안을 확인하지 못했습니다 · 저장 공간을 확인해 주세요.':kind?'초안 보관 실패 · 새로고침 전에 공유 저장하거나 내보내세요.':'';
  }
function fingerprint(state){return JSON.stringify(normalizeState(state||{}));}

const DIFF_INITIAL_LIMIT = 80;
function renderDiff(summary,list,groups,message='',{initialLimit=DIFF_INITIAL_LIMIT}={}){
  const count=groups.reduce((sum,group)=>sum+group.items.length,0);
  summary.textContent=message||(count?count+'개 변경 사항이 있습니다.':'변경 사항이 없습니다.');
  if(!groups.length){list.innerHTML='<div class="diff-empty">변경 사항이 없습니다.</div>';return 0;}
  const limits=groups.map(group=>Math.min(group.items.length,Math.max(1,Number(initialLimit)||DIFF_INITIAL_LIMIT)));
  const openState=groups.map(()=>true);
  function draw(focusInfo=null){
    list.innerHTML=groups.map((group,index)=>{
      const total=group.items.length,visible=Math.min(total,limits[index]),remaining=total-visible;
      return '<details class="diff-group" data-diff-group="'+index+'"'+(openState[index]?' open':'')+'>'
        +'<summary><strong>'+escapeHtml(group.title)+'</strong><span class="diff-count">'+visible+' / '+total+'건</span></summary>'
        +'<ul>'+group.items.slice(0,visible).map(item=>'<li>'+escapeHtml(item)+'</li>').join('')+'</ul>'
        +(remaining>0?'<button type="button" class="diff-more-btn" data-diff-more="'+index+'">나머지 '+remaining+'건 더보기</button>':'')
        +'</details>';
    }).join('');
    list.querySelectorAll('details.diff-group').forEach(details=>{
      details.addEventListener('toggle',()=>{openState[Number(details.dataset.diffGroup)]=details.open;});
    });
    list.querySelectorAll('[data-diff-more]').forEach(button=>{
      button.onclick=()=>{
        const index=Number(button.dataset.diffMore),previousVisible=limits[index];
        limits[index]=groups[index].items.length;
        draw({groupIndex:index,itemIndex:previousVisible});
      };
    });
    if(focusInfo){
      const item=list.querySelector('details[data-diff-group="'+focusInfo.groupIndex+'"] li:nth-child('+(focusInfo.itemIndex+1)+')');
      if(item){item.tabIndex=-1;item.focus({preventScroll:true});}
    }
  }
  draw();
  return count;
}
