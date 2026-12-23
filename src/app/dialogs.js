/** Dialog stack, choice resolution, history back-button sync and focus restoration; no document I/O. */
function createDialogs({$, $$, body, hideBackground=false, win = window}) {
  let noticeResolver=null, noticeInputValue='', countdownTimer=null, observer=null;
  const dialogFocusOrigins=new WeakMap(), openDialogStack=[];
  const backgroundInert=new Map();
  // Keep only initial markup. Closed dialogs may still hold private text or image bytes.
  const exportDialogs=$$('body > [role="dialog"]').map(dialog=>dialog.cloneNode(true));
  const HISTORY_KEY='__tripDialog';
  const historySessionId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  let historyActive=false, trackedDepth=0, pendingGoTarget=null;
  let savedScrollRestoration=null, scrollRestorationTimer=null;

function holdScrollRestoration(){
    if(scrollRestorationTimer!==null){clearTimeout(scrollRestorationTimer);scrollRestorationTimer=null;}
    if(!win?.history||!('scrollRestoration' in win.history))return;
    if(savedScrollRestoration===null){
      try{savedScrollRestoration=win.history.scrollRestoration;}catch(_){savedScrollRestoration=null;return;}
    }
    try{win.history.scrollRestoration='manual';}catch(_){}
  }
function restoreScrollRestoration(){
    if(scrollRestorationTimer!==null){clearTimeout(scrollRestorationTimer);scrollRestorationTimer=null;}
    if(savedScrollRestoration===null)return;
    const previous=savedScrollRestoration;savedScrollRestoration=null;
    if(!win?.history||!('scrollRestoration' in win.history))return;
    try{win.history.scrollRestoration=previous;}catch(_){}
  }
function scheduleScrollRestorationRelease(){
    if(savedScrollRestoration===null||openDialogStack.length>0||trackedDepth>0||pendingGoTarget!==null)return;
    if(scrollRestorationTimer!==null)clearTimeout(scrollRestorationTimer);
    scrollRestorationTimer=setTimeout(()=>{
      scrollRestorationTimer=null;
      if(openDialogStack.length===0&&trackedDepth===0&&pendingGoTarget===null)restoreScrollRestoration();
    },0);
  }

function isPlainState(value){return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);}
function withoutHistoryKey(state){if(!isPlainState(state))return state??null;const copy={...state};delete copy[HISTORY_KEY];return Object.keys(copy).length?copy:null;}
function withHistoryEntry(state,depth){const base=isPlainState(state)?{...state}:{};base[HISTORY_KEY]={session:historySessionId,depth};return base;}
function readHistoryDepth(){const entry=win?.history?.state?.[HISTORY_KEY];return entry&&entry.session===historySessionId&&Number.isInteger(entry.depth)&&entry.depth>0?entry.depth:0;}
function syncDialogHistory(){
    if(!historyActive||!win?.history||pendingGoTarget!==null)return;
    const desired=openDialogStack.length;
    if(desired>trackedDepth){
      holdScrollRestoration();
      while(trackedDepth<desired){
        const nextDepth=trackedDepth+1;
        try{win.history.pushState(withHistoryEntry(win.history.state,nextDepth),'');trackedDepth=nextDepth;}
        catch(_){break;}
      }
      if(trackedDepth===0&&pendingGoTarget===null)restoreScrollRestoration();
      return;
    }
    if(desired<trackedDepth){
      const currentDepth=readHistoryDepth();
      if(currentDepth<trackedDepth)trackedDepth=currentDepth;
      if(desired<trackedDepth){
        const delta=trackedDepth-desired;
        pendingGoTarget=desired;
        try{win.history.go(-delta);}
        catch(_){pendingGoTarget=null;trackedDepth=readHistoryDepth();scheduleScrollRestorationRelease();}
      }else{
        scheduleScrollRestorationRelease();
      }
    }
  }
function dismissDialogsForHistory(targetDepth){
    const targets=openDialogStack.slice(targetDepth).reverse();
    for(const dialog of targets){
      if(dialog.hidden||!openDialogStack.includes(dialog))continue;
      closeTopDialog(dialog);
      removeClosedDialogs({syncHistory:false});
    }
  }
function handlePopState(){
    if(!historyActive)return;
    const actualDepth=readHistoryDepth();
    if(pendingGoTarget!==null){
      const expected=pendingGoTarget;pendingGoTarget=null;
      trackedDepth=Math.min(actualDepth,openDialogStack.length);
      if(actualDepth<expected&&actualDepth<openDialogStack.length)dismissDialogsForHistory(actualDepth);
      syncDialogHistory();
      scheduleScrollRestorationRelease();
      return;
    }
    if(actualDepth>openDialogStack.length){
      try{win.history.replaceState(withoutHistoryKey(win.history.state),'');}catch(_){}
      return;
    }
    trackedDepth=actualDepth;
    if(actualDepth<openDialogStack.length)dismissDialogsForHistory(actualDepth);
    scheduleScrollRestorationRelease();
  }
function closeNotice(result){const field=$('#noticeField');noticeInputValue=!field.hidden?$('#noticeInput').value.trim():'';$('#noticeDialog').hidden=true;$('#sessionCountdown').hidden=true;field.hidden=true;clearInterval(countdownTimer);const resolve=noticeResolver;noticeResolver=null;if(resolve)resolve(result);}

function showChoice({title,message,choices,countdown=false,input=null}){if(noticeResolver)closeNotice('replaced');noticeInputValue='';$('#noticeTitle').textContent=title;$('#noticeMessage').textContent=message;const field=$('#noticeField');field.hidden=!input;if(input){$('#noticeFieldLabel').textContent=input.label||'메모';$('#noticeInput').value=input.value||'';$('#noticeInput').placeholder=input.placeholder||'';}const actions=$('#noticeActions');actions.innerHTML='';choices.forEach(choice=>{const b=document.createElement('button');b.type='button';b.textContent=choice.label;b.className=choice.className||'action-muted';b.onclick=()=>closeNotice(choice.value);actions.appendChild(b);});$('#sessionCountdown').hidden=!countdown;showDialog($('#noticeDialog'));if(input)setTimeout(()=>$('#noticeInput').focus(),0);return new Promise(resolve=>noticeResolver=resolve);}

function focusableIn(dialog){
    return Array.from(dialog.querySelectorAll('button,input,select,textarea,a[href],[tabindex]'))
      .filter(element=>element.tabIndex>=0&&!element.matches(':disabled')&&!element.closest('[inert]')&&element.getClientRects().length);
  }

function setFieldError(id,message=''){const input=$('#'+id),error=$('#'+id+'Error');input.setAttribute('aria-invalid',message?'true':'false');error.textContent=message;error.hidden=!message;}

function rememberDialogOrigin(dialog){
    const element=document.activeElement;
    const action=['data-edit-expense','data-category-edit','data-media','data-edit-photo','data-edit-reference','data-version-action'].find(name=>element?.hasAttribute(name));
    const scope=element?.closest('[role="dialog"],[data-row-id],[data-photo-id]');
    const scopeSelector=scope?.id?'#'+CSS.escape(scope.id):scope?.hasAttribute('data-photo-id')?'[data-photo-id="'+CSS.escape(scope.dataset.photoId)+'"]':scope?.hasAttribute('data-row-id')?'[data-row-id="'+CSS.escape(scope.dataset.rowId)+'"]':'';
    const selector=element?.id?'#'+CSS.escape(element.id):action?scopeSelector+' ['+action+'="'+CSS.escape(element.getAttribute(action))+'"]':null;
    const parent=element?.closest('[role="dialog"]');
    const menuFallback=element?.closest('#toolsMenu')?{element:$('#toolsToggle'),selector:'#toolsToggle'}:null;
    const moreDisclosure=element?.closest('.schedule-more');
    const moreFallback=moreDisclosure?{element:moreDisclosure.querySelector('summary'),selector:scopeSelector?scopeSelector+' .schedule-more > summary':null}:null;
    dialogFocusOrigins.set(dialog,{element,selector,fallback:moreFallback||dialogFocusOrigins.get(parent)||menuFallback});
  }

function setInertAttribute(element,{inert:value,hidden}){
    if(hideBackground){
      if(hidden===null)element.removeAttribute('aria-hidden');
      else element.setAttribute('aria-hidden',hidden);
    }
    if(value===null)element.removeAttribute('inert');
    else element.setAttribute('inert',value);
  }

function activeDialog(){return openDialogStack.findLast(dialog=>!dialog.hidden);}

function updateDialogBackground(dialog=activeDialog()){
    // Modal sections are siblings in the app shell, including stacked dialogs.
    const background=new Set(dialog?Array.from(body.children).filter(element=>element!==dialog&&!['SCRIPT','STYLE','TEMPLATE'].includes(element.tagName)):[]);
    for(const [element,previous] of backgroundInert){
      if(background.has(element))continue;
      setInertAttribute(element,previous);backgroundInert.delete(element);
    }
    for(const element of background){
      if(backgroundInert.has(element))continue;
      backgroundInert.set(element,{inert:element.getAttribute('inert'),hidden:element.getAttribute('aria-hidden')});
      if(hideBackground)element.setAttribute('aria-hidden','true');
      element.inert=true;
    }
    body.classList.toggle('modal-open',Boolean(dialog));
  }

function focusDialog(dialog){
    (focusableIn(dialog)[0]||dialog).focus();
  }

function removeClosedDialogs({syncHistory=true}={}){
    const previous=openDialogStack.at(-1);
    let saved,removed=false;
    for(let index=openDialogStack.length-1;index>=0;index--){
      const dialog=openDialogStack[index];
      if(!dialog.hidden)continue;
      if(index===openDialogStack.length-1)saved=dialogFocusOrigins.get(dialog);
      openDialogStack.splice(index,1);dialogFocusOrigins.delete(dialog);removed=true;
    }
    if(removed&&syncHistory)syncDialogHistory();
    const next=openDialogStack.at(-1);
    if(previous===next)return;
    updateDialogBackground();
    for(let entry=saved;entry;entry=entry.fallback){
      const origin=entry.element?.isConnected?entry.element:entry.selector?$(entry.selector):null;
      if(origin instanceof HTMLElement&&origin.getClientRects().length&&(!next||next.contains(origin))){
        origin.focus();if(document.activeElement===origin)return;
      }
    }
    if(next)focusDialog(next);
  }

function showDialog(dialog){
    removeClosedDialogs({syncHistory:false});
    if(dialog.hidden)rememberDialogOrigin(dialog);
    dialog.hidden=false;
    registerDialogState(dialog);
  }

function closeDialog(dialog){
    dialog.hidden=true;
    removeClosedDialogs();
  }

function closeTopDialog(dialog){const closeId={checklistDialog:'checklistCancel',authDialog:'authCancel',versionDialog:'closeVersionsBtn',versionCompareDialog:'versionCompareClose',categoryDialog:'categoryCancel',ledgerSettingsDialog:'ledgerSettingsClose',expenseDialog:'expenseEditCancel',scheduleTimeDialog:'scheduleTimeCancel',mapDialog:'mapCancel',referenceDialog:'referenceCancel',photoEditDialog:'photoEditCancel',importDialog:'importCancel',exportDialog:'exportCancel',photoViewer:'photoViewerClose',timetableDetail:'timetableDetailClose'}[dialog.id];if(dialog.id==='noticeDialog'){closeNotice($('#sessionCountdown').hidden?'cancel':'continue');return;}if(closeId)$('#'+closeId)?.click();}

function registerDialogState(dialog){
    if(dialog.hidden){removeClosedDialogs();return;}
    if(openDialogStack.includes(dialog)){syncDialogHistory();return;}
    if(!dialogFocusOrigins.has(dialog))rememberDialogOrigin(dialog);
    openDialogStack.push(dialog);updateDialogBackground();syncDialogHistory();
    requestAnimationFrame(()=>{
      if(activeDialog()===dialog&&!dialog.contains(document.activeElement))focusDialog(dialog);
    });
  }

function guardDialogFocus(event){
    const dialog=activeDialog();
    if(dialog&&!dialog.contains(event.target))focusDialog(dialog);
  }

function handleDialogKey(event){
    const dialog=activeDialog();if(!dialog)return;
    if(event.key==='Escape'){event.preventDefault();closeTopDialog(dialog);return;}
    if(dialog.id==='noticeDialog'&&event.key==='Enter'&&!event.isComposing&&event.target?.id==='noticeInput'&&!$('#noticeField').hidden){
      event.preventDefault();$('#noticeActions .action-primary')?.click();return;
    }
    if(event.key!=='Tab')return;
    const focusable=focusableIn(dialog),first=focusable[0],last=focusable.at(-1),active=document.activeElement;
    if(!focusable.includes(active)||(event.shiftKey?active===first:active===last)){
      event.preventDefault();((event.shiftKey?last:first)||dialog).focus();
    }
  }

function initializeDialogAccessibility(){
    if(observer)return;
    const dialogs=$$('[role="dialog"]');dialogs.forEach(dialog=>{if(!dialog.hasAttribute('tabindex'))dialog.tabIndex=-1;});
    observer=new MutationObserver(records=>{
      removeClosedDialogs();
      for(const record of records)if(record.type==='attributes')registerDialogState(record.target);
      if(records.some(record=>record.type==='childList'))updateDialogBackground();
    });
    dialogs.forEach(dialog=>observer.observe(dialog,{attributes:true,attributeFilter:['hidden']}));
    observer.observe(body,{childList:true});
    document.addEventListener('keydown',handleDialogKey,true);
    document.addEventListener('focusin',guardDialogFocus,true);
    if(win?.history?.state?.[HISTORY_KEY]){
      try{win.history.replaceState(withoutHistoryKey(win.history.state),'');}catch(_){}
    }
    historyActive=true;trackedDepth=0;pendingGoTarget=null;
    win?.addEventListener?.('popstate',handlePopState);
  }
  function clonePageForExport(){
    const page=document.documentElement.cloneNode(true),clonedChildren=page.querySelector('body').children;
    Array.from(body.children).forEach((element,index)=>{
      if(backgroundInert.has(element))setInertAttribute(clonedChildren[index],backgroundInert.get(element));
    });
    for(const template of exportDialogs){
      page.querySelector('body > #'+template.id).replaceWith(template.cloneNode(true));
    }
    page.querySelector('.editor-bar')?.removeAttribute('aria-busy');
    return page;
  }
  function startNoticeCountdown() {
    let seconds=60;const countdown=$('#sessionCountdown');
    countdown.textContent=seconds+'초 후 자동 로그아웃됩니다.';
    countdownTimer=setInterval(()=>{seconds--;countdown.textContent=Math.max(0,seconds)+'초 후 자동 로그아웃됩니다.';},1000);
  }
  function clearCountdown(){clearInterval(countdownTimer);}
  function dispose(){
    historyActive=false;pendingGoTarget=null;trackedDepth=0;
    restoreScrollRestoration();
    win?.removeEventListener?.('popstate',handlePopState);
    observer?.disconnect();observer=null;openDialogStack.length=0;updateDialogBackground();
    document.removeEventListener('keydown',handleDialogKey,true);document.removeEventListener('focusin',guardDialogFocus,true);clearCountdown();
  }
  return Object.freeze({clonePageForExport,closeDialog,closeNotice,showChoice,focusableIn,setFieldError,rememberDialogOrigin,showDialog,closeTopDialog,registerDialogState,initializeDialogAccessibility,startNoticeCountdown,clearCountdown,dispose,inputValue:()=>noticeInputValue});
}
