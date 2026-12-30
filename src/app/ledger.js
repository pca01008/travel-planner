function createLedgerController({$,CURRENCY_CODES,DEFAULT_BUDGET_KRW,DEFAULT_CATEGORIES,DEFAULT_EXCHANGE_RATE,DELETED_CATEGORY_ID,EXPORT_BASE_NAME,ICON_CANDIDATES,LEDGER_CURRENCIES,calculateExpenseInput,clone,currencyLabel,decorateButtonIcons,documentAdapter,documentSession,emptyExpenseInput,escapeHtml,finishMutation,formatKrw,formatUsd,isOperationBusy,isQuotePaidExpense,parseLedgerRate,requireEditor,resetInactivityTimer,setFieldError,setStatus,showChoice,showDialog,summarizeLedgerTotals,todayLocal,uid,updateDirtyState}) {
let expenses = [];
let categories = DEFAULT_CATEGORIES.map(item => ({...item}));
let exchangeRate = DEFAULT_EXCHANGE_RATE;
let exchangeRateUpdated = '';
let budgetKrw = DEFAULT_BUDGET_KRW;
let settingsRateTouched = false;
let settingsOpenedRate = null;
let editingCategoryId = null;
let categoryEditSnapshot = null;
let editingExpenseId = null;
let selectedCategoryIcon = '📦';
let initializedExpenseDate=null;
let expenseInput=emptyExpenseInput(),expenseEditInput=emptyExpenseInput(),expenseEditSnapshot=null,expenseAddPending=false,expenseEntryExpanded=false,expenseRepeatEntry=false;
  function hasExpenseDraft(){return Boolean($('#expenseName')?.value.trim()||expenseInput.krw||expenseInput.usd);}
  function ensureRepeatSwitch(){
    const form=$('.add-expense'),addBtn=$('#addExpense');
    if(!form||!addBtn||typeof document?.createElement!=='function')return;
    let row=form.querySelector('.expense-repeat-row');
    if(!row){
      row=document.createElement('div');
      row.className='expense-repeat-row';
      row.innerHTML='<button type="button" class="expense-repeat-switch" role="switch" aria-checked="false" data-toggle-expense-repeat><span class="switch-track" aria-hidden="true"></span><span>계속 입력</span></button>';
      addBtn.before(row);
    }
    const toggle=row.querySelector('[data-toggle-expense-repeat]');
    if(toggle)toggle.setAttribute('aria-checked',String(expenseRepeatEntry));
  }
  function setExpenseEntryOpen(open,{focus=false}={}){
    expenseEntryExpanded=Boolean(open);
    const entry=$('.expense-entry');if(!entry)return;
    entry.classList.toggle('is-collapsed',!expenseEntryExpanded);
    const toggle=entry.querySelector('.expense-entry-toggle');
    if(toggle)toggle.setAttribute('aria-expanded',String(expenseEntryExpanded));
    if(focus&&expenseEntryExpanded)$('#expenseName')?.focus();
  }
  function clearExpenseEntry(){
    expenseInput=emptyExpenseInput();
    expenseRepeatEntry=false;expenseEntryExpanded=false;
    $('#expenseName').value='';$('#expenseDate').value=todayLocal();
    setExpenseCategoryOptions($('#expenseCategory'));
    drawExpenseInput();syncExpenseEntryState();
  }
  function syncExpenseEntryState(){
    if(hasExpenseDraft()||expenseRepeatEntry)expenseEntryExpanded=true;
    setExpenseEntryOpen(expenseEntryExpanded);
    ensureRepeatSwitch();
  }
  function drawExpenseInput(edit=false,submit=false){
    const form=edit?expenseEditInput:expenseInput,prefix=edit?'expenseEdit':'expense',result=calculateExpenseInput(form,exchangeRate);
    const preserved=Boolean(form.original&&!form.touched);
    const krwInput=$('#'+prefix+'Krw'),krwHint=$('#'+prefix+'KrwHint'),usdInput=$('#'+prefix+'Usd'),usdHint=$('#'+prefix+'UsdHint');
    const autoBtn=document.querySelector('[data-auto-krw="'+(edit?'edit':'entry')+'"]');
    if(krwInput){
      const autoKrw=Boolean(result.money&&result.money.amountSource==='usd');
      const showAutoValue=preserved?true:Boolean(form.krwAuto&&autoKrw);
      const value=preserved?String(result.money.amountKrw):(showAutoValue?String(result.money.amountKrw):form.krw);
      if(!form.composing&&krwInput.value!==value)krwInput.value=value;
      const error=(!result.empty||submit)?result.errors.krw:'';
      const emptyFallback=!error&&!preserved&&!form.krwAuto&&autoKrw&&!form.krw.trim();
      krwInput.setAttribute('aria-invalid',error?'true':'false');
      krwHint.textContent=error||(autoKrw&&showAutoValue?'수동 환율로 자동 계산':emptyFallback?'비워 두면 환율로 자동 계산 ('+formatKrw(result.money.amountKrw)+')':'');
      krwHint.classList.toggle('amount-error',Boolean(error));
      if(autoBtn){
        const canAuto=Boolean(form.usd.trim()&&!result.errors.usd&&!form.krwAuto&&!(preserved&&result.money?.amountSource==='usd'));
        autoBtn.hidden=!canAuto;
      }
    }
    if(usdInput){
      const legacyAutoUsd=Boolean(preserved&&result.money?.amountSource==='krw'&&result.money.amountUsd!==null);
      const value=preserved?(result.money.amountUsd===null?'':String(result.money.amountUsd)):form.usd;
      if(!form.composing&&usdInput.value!==value)usdInput.value=value;
      const error=(!result.empty||submit)?result.errors.usd:'';
      usdInput.setAttribute('aria-invalid',error?'true':'false');
      usdHint.textContent=error||(legacyAutoUsd?'수동 환율로 자동 계산':'');
      usdHint.classList.toggle('amount-error',Boolean(error));
    }
    if(!edit&&hasExpenseDraft())setExpenseEntryOpen(true);
    if(submit&&!result.money){$('#'+prefix+(result.errors.usd?'Usd':'Krw')).focus();setStatus('금액을 확인해 주세요.');}
    return result.money;
  }
  function handleExpenseInput(event){
    const match=event.target.id?.match(/^(expense|expenseEdit)(Krw|Usd)$/);if(!match)return;
    const edit=match[1]==='expenseEdit',form=edit?expenseEditInput:expenseInput,currency=match[2].toLowerCase();
    form[currency]=event.target.value;
    if(currency==='krw')form.krwAuto=false;
    else if(!form.krw.trim())form.krwAuto=true;
    form.touched=true;form.composing=Boolean(event.isComposing);
    drawExpenseInput(edit);
  }
  function enableAutoKrw(edit=false){
    const form=edit?expenseEditInput:expenseInput;
    if(!form.usd.trim())return;
    form.krw='';form.krwAuto=true;form.touched=true;form.composing=false;
    drawExpenseInput(edit);
    $('#'+(edit?'expenseEdit':'expense')+'Krw')?.focus();
  }

function configureCurrencyLabels(){
    // Keep the deployed legacy DOM and wording byte-for-byte equivalent.
    if(CURRENCY_CODES.base==='KRW'&&CURRENCY_CODES.quote==='USD')return;
    for(const [slot,suffix] of [['krw','Krw'],['usd','Usd']]){
      const currency=LEDGER_CURRENCIES[slot];
      for(const prefix of ['expense','expenseEdit']){
        const label=document.querySelector('label[for="'+prefix+suffix+'"]>span');
        if(label)label.textContent=currency.label+' ('+currency.code+')';
      }
    }
    const baseTitle=document.querySelector('.money-total-title');
    if(baseTitle)baseTitle.textContent='총 지출 ('+currencyLabel('krw')+' 기준)';
    const baseOnlyLabel=document.querySelector('.money-total-base-label');
    if(baseOnlyLabel)baseOnlyLabel.textContent=currencyLabel('krw')+' 결제';
    const quoteLabel=document.querySelector('.money-total-quote-label');
    if(quoteLabel)quoteLabel.textContent=currencyLabel('usd')+' 결제';
    const rate=document.querySelector('.exchange-rate-control');
    if(rate){rate.firstElementChild.textContent='1 '+CURRENCY_CODES.quote;rate.lastElementChild.textContent=CURRENCY_CODES.base;
      rate.querySelector('input').setAttribute('aria-label','1 '+CURRENCY_CODES.quote+' 기준 '+currencyLabel('krw')+' 환율');}
    const settings=document.querySelector('.ledger-settings-rate-control');
    if(settings){settings.firstChild.textContent='1 '+CURRENCY_CODES.quote+' = ';settings.lastChild.textContent=' '+CURRENCY_CODES.base;}
  }
  function getCategory(id) { return categories.find(item=>item.id===id) || categories.find(item=>item.id==='misc') || categories[0]; }
  function setExpenseCategoryOptions(select,selected='',includeDeleted=false){if(!select)return;const items=categories.filter(item=>item.id!==DELETED_CATEGORY_ID||includeDeleted||item.id===selected);select.innerHTML=items.map(item=>'<option value="'+escapeHtml(item.id)+'"'+(item.id===DELETED_CATEGORY_ID?' disabled':'')+'>'+escapeHtml(item.icon+' '+item.name)+'</option>').join('');if(items.some(item=>item.id===selected))select.value=selected;}
  function formatExpenseDate(date){return date?date.replace(/-/g,'.'):'날짜 미지정';}
  function renderLedgerAmounts(base,quote,source=''){
    const automatic=' <small>자동 계산</small>';
    const baseHtml='<span class="ledger-amount-base">'+escapeHtml(base)+(source==='usd'?automatic:'')+'</span>';
    if(quote===null||quote===undefined||quote==='')return baseHtml;
    return baseHtml+' <span class="ledger-amount-quote">('+escapeHtml(quote)+')</span>';
  }
  function renderCategoryTotalAmount(items){
    const summary=summarizeLedgerTotals(items);
    if(!summary.hasQuotePaid)return renderLedgerAmounts(summary.totalBase,null);
    const quoteText=summary.hasBaseOnly?currencyLabel('usd')+' '+summary.quotePaidQuote+' 포함':summary.quotePaidQuote;
    return renderLedgerAmounts(summary.totalBase,quoteText);
  }
  function renderLedger() {
    configureCurrencyLabels();
    const totals=summarizeLedgerTotals(expenses);
    $('#totalKrw').textContent=totals.totalBase;
    const baseOnlyEl=$('#totalBaseOnly');if(baseOnlyEl)baseOnlyEl.textContent=totals.baseOnlyBase;
    $('#totalUsd').textContent=totals.quotePaidQuote;
    const quoteBaseEl=$('#totalQuoteBase');if(quoteBaseEl)quoteBaseEl.textContent=totals.hasQuotePaid?'('+totals.quotePaidBase+')':'';
    $('#exchangeRate').value=String(exchangeRate);$('#exchangeRateUpdated').textContent=exchangeRateUpdated?'수정 '+new Date(exchangeRateUpdated).toLocaleDateString('ko-KR'):'수동 환율';
    const select=$('#expenseCategory'),previous=select.value;setExpenseCategoryOptions(select,previous);
    const groups=new Map(categories.map(category=>[category.id,{category,items:[],sum:0}]));
    let totalKrwSum=0;
    for(const item of expenses){
      const amount=Number(item.amountKrw)||0,group=groups.get(item.categoryId);
      totalKrwSum+=amount;
      if(group){group.items.push(item);group.sum+=amount;}
    }
    $('#categorySummary').innerHTML=Array.from(groups.values(),({category,items,sum})=>{
      if(!items.length)return '';
      const pct=totalKrwSum>0?Math.max(0,Math.min(100,Math.round((sum/totalKrwSum)*100))):0;
      return '<div class="category-total"><div class="category-total-top"><span class="category-label">'+escapeHtml(category.icon+' '+category.name)+'</span><span class="category-share">'+items.length+'건 · '+pct+'%</span></div><b class="ledger-amount">'+renderCategoryTotalAmount(items)+'</b><div class="category-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></div></div>';
    }).join('')||'<div class="diff-empty">아직 카테고리별 내역이 없습니다.</div>';
    if($('#settingsCategoryList'))$('#settingsCategoryList').innerHTML=categories.map(category=>'<span class="category-chip'+(category.system?' system':'')+'"><b>'+escapeHtml(category.icon)+'</b>'+escapeHtml(category.name)+(category.system?'':'<button data-category-edit="'+escapeHtml(category.id)+'" aria-label="'+escapeHtml(category.name)+' 수정" type="button">수정</button><button data-category-delete="'+escapeHtml(category.id)+'" aria-label="'+escapeHtml(category.name)+' 삭제" type="button">삭제</button>')+'</span>').join('');
    if($('#ledgerSettingsDialog')&&!$('#ledgerSettingsDialog').hidden&&!settingsRateTouched)revertSettingsRate();
    $('#expenses').innerHTML=expenses.length?expenses.map((item,index)=>{
      const category=groups.get(item.categoryId)?.category||getCategory(item.categoryId);
      const id=escapeHtml(item.id),name=escapeHtml(item.name);
      return '<div class="expense" data-expense-id="'+id+'"><div class="expense-copy"><div class="expense-primary"><b>'+name+'</b></div><div class="expense-meta"><time class="expense-date" datetime="'+escapeHtml(item.date||'')+'">'+escapeHtml(formatExpenseDate(item.date))+'</time><span class="expense-category-badge">'+escapeHtml(category.icon+' '+category.name)+'</span></div></div><div class="expense-side"><strong class="expense-amount ledger-amount">'+renderLedgerAmounts(formatKrw(item.amountKrw),isQuotePaidExpense(item)?formatUsd(item.amountUsd):null,item.amountSource)+'</strong><div class="expense-actions"><button class="expense-action" data-icon="up" data-move-expense="'+id+'" data-move-direction="-1" type="button" aria-label="'+name+' 위로 이동" title="위로 이동"'+(index===0?' disabled':'')+'></button><button class="expense-action" data-icon="down" data-move-expense="'+id+'" data-move-direction="1" type="button" aria-label="'+name+' 아래로 이동" title="아래로 이동"'+(index===expenses.length-1?' disabled':'')+'></button><button class="expense-action" data-edit-expense="'+id+'" aria-label="'+name+' 수정" data-icon="edit" type="button">수정</button><button class="expense-action delete" data-remove-expense="'+id+'" aria-label="'+name+' 삭제" type="button">삭제</button></div></div></div>';
    }).join(''):'<div class="remark">'+'아직 기록된 경비가 없습니다.'+'</div>';
    if(documentAdapter.migrationNotice()){let notice=$('#ledgerMigrationNotice');if(!notice){notice=document.createElement('p');notice.id='ledgerMigrationNotice';notice.className='remark';$('.expense-entry').before(notice);}notice.textContent=documentAdapter.migrationNotice();}
    const moneyBadge=$('#tab-money .nav-badge');if(moneyBadge)moneyBadge.textContent=expenses.length?expenses.length+'건':'';
    drawExpenseInput();
    decorateButtonIcons($('.moneyday')||document);syncExpenseEntryState();
    const dateField=$('#expenseDate');
    if(dateField!==initializedExpenseDate){
      initializedExpenseDate=dateField;
      if(!dateField.value)dateField.value=todayLocal();
    }
  }

  async function addExpense(){
    if(expenseAddPending)return;
    if(!$('#expenseName').value.trim()){$('#expenseName').focus();setStatus('항목을 입력해 주세요.');return;}
    if(!drawExpenseInput(false,true))return;
    expenseAddPending=true;
    const release=()=>{expenseAddPending=false;};
    try{await requireEditor('ledger',()=>{
      try{
        const money=drawExpenseInput(false,true),name=$('#expenseName').value.trim();if(!money||!name)return;
        expenses.push({id:uid('expense'),name,date:$('#expenseDate').value,categoryId:$('#expenseCategory').value||'misc',...money});
        $('#expenseName').value='';expenseInput=emptyExpenseInput();
        const narrow=typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(max-width:767px)').matches;
        const keepOpen=!narrow||expenseRepeatEntry;
        expenseEntryExpanded=keepOpen;
        renderLedger();finishMutation();
        queueMicrotask(()=>{
          if(keepOpen)$('#expenseName')?.focus();
          else{
            const toggle=$('.expense-entry-toggle');
            if(toggle&&toggle.getClientRects().length)toggle.focus({preventScroll:true});
          }
        });
      }finally{release();}
    },release);}catch(error){release();throw error;}
  }
  async function requestExpenseEdit(id){if(!expenses.some(item=>item.id===id))return;await requireEditor('ledger',()=>openExpenseDialog(id));}
  function ledgerConflict(selector,message=''){
    const alert=$(selector);
    alert.hidden=!message;alert.textContent=message;
    if(message)setStatus(message);
  }
  function openExpenseDialog(id){
    ledgerConflict('#expenseConflict');
    const item=expenses.find(entry=>entry.id===id);if(!item)return;editingExpenseId=id;expenseEditSnapshot=JSON.stringify(item);
    expenseEditInput={krw:item.amountSource==='usd'?'':String(item.amountKrw),usd:item.amountSource==='krw'||item.amountUsd===null?'':String(item.amountUsd),krwAuto:item.amountSource==='usd',original:clone(item),touched:false,composing:false};
    $('#expenseEditDate').value=item.date;setExpenseCategoryOptions($('#expenseEditCategory'),item.categoryId,item.categoryId===DELETED_CATEGORY_ID);$('#expenseEditName').value=item.name;setFieldError('expenseEditName');drawExpenseInput(true);showDialog($('#expenseDialog'));$('#expenseEditName').focus();
  }
  function expenseStillCurrent(id,snapshot,target){
    if(!target||JSON.stringify(target)!==snapshot)return false;
    const {pendingRemoteState,lastSavedState}=documentSession.snapshot();
    if(!pendingRemoteState)return true;
    const find=state=>state?.expenses?.find(entry=>entry.id===id);
    const remote=JSON.stringify(find(pendingRemoteState.state));
    // A private edit or addition may differ from both unchanged shared copies.
    return remote===snapshot||Boolean(lastSavedState&&remote===JSON.stringify(find(lastSavedState)));
  }
  async function saveExpenseChanges(){
    if(!$('#expenseEditName').value.trim()){setFieldError('expenseEditName','항목을 입력해 주세요.');$('#expenseEditName').focus();return;}
    if(!drawExpenseInput(true,true))return;
    const id=editingExpenseId,snapshot=expenseEditSnapshot;
    await requireEditor('ledger',()=>{
      const target=expenses.find(entry=>entry.id===id);
      if(!expenseStillCurrent(id,snapshot,target)){ledgerConflict('#expenseConflict','내역이 변경되었습니다. 취소 후 최신 내역을 다시 확인해 주세요.');return;}
      const money=drawExpenseInput(true,true);if(!money)return;
      Object.assign(target,{name:$('#expenseEditName').value.trim(),date:$('#expenseEditDate').value,categoryId:$('#expenseEditCategory').value||'misc',...money});
      $('#expenseDialog').hidden=true;editingExpenseId=null;expenseEditInput=emptyExpenseInput();renderLedger();finishMutation();
    });
  }
  function restoreExpenseFocus(id,direction){
    // Authentication and confirmation dialogs release their inert background on close.
    queueMicrotask(()=>{
      const row=id?$('#expenses [data-expense-id="'+CSS.escape(id)+'"]'):null;
      const sameDirection=row?.querySelector('[data-move-direction="'+direction+'"]:not(:disabled)');
      const otherDirection=direction&&row?.querySelector('[data-move-expense]:not(:disabled)');
      const toggle=$('.expense-entry-toggle');
      const fallback=(!expenseEntryExpanded&&toggle?.getClientRects?.().length)?toggle:$('#expenseName');
      (sameDirection||otherDirection||row?.querySelector('[data-edit-expense]')||fallback)?.focus();
    });
  }
  async function moveExpense(id,direction){
    await requireEditor('ledger',()=>{
      const index=expenses.findIndex(item=>item.id===id),next=index+direction;
      if(index<0||next<0||next>=expenses.length)return;
      const [item]=expenses.splice(index,1);expenses.splice(next,0,item);
      renderLedger();finishMutation();restoreExpenseFocus(id,direction);
    });
  }
  async function deleteExpense(id){
    const item=expenses.find(x=>x.id===id);if(!item)return;
    const snapshot=JSON.stringify(item);
    const choice=await showChoice({title:'가계부 항목을 삭제할까요?',message:item.name+' 항목을 삭제합니다.',choices:[{label:'취소',value:'cancel'},{label:'삭제',value:'delete',className:'action-danger'}]});
    if(choice!=='delete')return;
    await requireEditor('ledger',()=>{
      const index=expenses.findIndex(item=>item.id===id);
      if(!expenseStillCurrent(id,snapshot,expenses[index])){
        setStatus('내역이 변경되었습니다. 최신 내역을 확인한 뒤 다시 시도해 주세요.');return;
      }
      expenses.splice(index,1);
      const neighbor=expenses[index]||expenses[index-1];
      renderLedger();finishMutation();restoreExpenseFocus(neighbor?.id);
    });
  }
  function renderIconPicker(){const names=['항공','숙박','식사','카페','자동차','택시','주유','주차','입장권','공연','자연','쇼핑','휴식','음료','선물','약','휴대폰','현금','상자','휴지통'],icons=ICON_CANDIDATES.includes(selectedCategoryIcon)?ICON_CANDIDATES:[...ICON_CANDIDATES,selectedCategoryIcon];const picker=$('#categoryIconPicker');picker.innerHTML=icons.map((icon,index)=>'<button class="'+(icon===selectedCategoryIcon?'active':'')+'" data-category-icon="'+escapeHtml(icon)+'" aria-label="'+(names[index]||'사용자 아이콘')+'" aria-pressed="'+(icon===selectedCategoryIcon)+'" type="button">'+escapeHtml(icon)+'</button>').join('');}
  function revertSettingsRate(){settingsRateTouched=false;settingsOpenedRate=exchangeRate;$('#settingsExchangeRate').value=String(exchangeRate);setFieldError('settingsExchangeRate');}
  function openLedgerSettings(){ledgerConflict('#categoryConflict');renderLedger();revertSettingsRate();showDialog($('#ledgerSettingsDialog'));setStatus(documentSession.snapshot().pendingDraft?'가계부 설정 중 · 저장되지 않음':'가계부 설정');}
  function openCategoryDialog(id=null){const cat=id?categories.find(item=>item.id===id):null;if(id&&(!cat||cat.system))return;editingCategoryId=id;categoryEditSnapshot=cat?JSON.stringify(cat):null;selectedCategoryIcon=cat?.icon||'📦';$('#categoryTitle').textContent=id?'카테고리 수정':'카테고리 추가';$('#categoryName').value=cat?.name||'';setFieldError('categoryName');renderIconPicker();showDialog($('#categoryDialog'));$('#categoryName').focus();}
  async function saveCategory(){
    const name=$('#categoryName').value.trim();
    if(!name){setFieldError('categoryName','카테고리 이름을 입력해 주세요.');$('#categoryName').focus();return;}
    if(editingCategoryId){
      const id=editingCategoryId;
      const find=items=>items?.find(item=>item.id===id);
      const target=find(categories);
      const latestCategory=()=>{
        const {pendingRemoteState,lastSavedState}=documentSession.snapshot();
        if(pendingRemoteState){
          const remote=find(pendingRemoteState.state.categories);
          if(!lastSavedState||JSON.stringify(remote)!==JSON.stringify(find(lastSavedState.categories)))return remote;
        }
        return find(categories);
      };
      const latest=latestCategory();
      if(!target||target.system||!latest||latest.system){
        const message='카테고리가 다른 곳에서 삭제되었습니다. 취소 후 최신 목록을 확인해 주세요.';
        setFieldError('categoryName',message);setStatus(message);
        return;
      }
      const shown=JSON.stringify(latest);
      if(shown!==categoryEditSnapshot){
        if(latest.name!==name||latest.icon!==selectedCategoryIcon){
          const choice=await showChoice({
            title:'다른 저장본에서 카테고리가 변경되었습니다.',
            message:'최신 공유 카테고리: '+latest.icon+' '+latest.name+'\n입력한 카테고리: '+selectedCategoryIcon+' '+name,
            choices:[{label:'취소',value:'cancel'},{label:'입력값으로 덮어쓰기',value:'overwrite',className:'action-primary'}]
          });
          if(choice!=='overwrite'||editingCategoryId!==id)return;
          if(JSON.stringify(latestCategory())!==shown){
            setFieldError('categoryName','카테고리가 다시 변경되었습니다. 확인 후 다시 적용해 주세요.');
            $('#categoryName').focus();return;
          }
        }
      }
      const current=find(categories);
      if(!current||current.system)return;
      current.name=name;current.icon=selectedCategoryIcon;
    }else{
      const deletedIndex=categories.findIndex(item=>item.id===DELETED_CATEGORY_ID);
      categories.splice(deletedIndex<0?categories.length:deletedIndex,0,{id:uid('category'),name,icon:selectedCategoryIcon,system:false});
    }
    $('#categoryDialog').hidden=true;editingCategoryId=null;categoryEditSnapshot=null;renderLedger();finishMutation();
  }
  async function deleteCategory(id){
    const cat=categories.find(item=>item.id===id);if(!cat||cat.system)return;
    ledgerConflict('#categoryConflict');
    // Reordering is harmless. Replacing one member with another changes the deletion.
    const affected=state=>({
      category:state?.categories?.find(item=>item.id===id),
      members:(state?.expenses||[]).filter(item=>item.categoryId===id).map(item=>item.id).sort()
    });
    const confirmed=affected({categories,expenses}),count=confirmed.members.length;
    const snapshot=JSON.stringify(confirmed);
    const choice=await showChoice({title:'카테고리를 삭제할까요?',message:count?count+'개 내역은 “삭제된 카테고리”로 이동합니다.':'이 카테고리를 삭제합니다.',choices:[{label:'취소',value:'cancel'},{label:'삭제',value:'delete',className:'action-danger'}]});
    if(choice!=='delete')return;
    await requireEditor('ledger',()=>{
      const {pendingRemoteState,lastSavedState}=documentSession.snapshot();
      const remoteChanged=pendingRemoteState&&JSON.stringify(affected(pendingRemoteState.state))!==JSON.stringify(affected(lastSavedState));
      if(JSON.stringify(affected({categories,expenses}))!==snapshot||remoteChanged){
        ledgerConflict('#categoryConflict','카테고리나 관련 내역이 변경되었습니다. 최신 목록을 확인한 뒤 다시 시도해 주세요.');
        return;
      }
      expenses.forEach(x=>{if(x.categoryId===id)x.categoryId=DELETED_CATEGORY_ID;});
      categories=categories.filter(x=>x.id!==id);renderLedger();finishMutation();
    });
  }
  function validateExchangeRate(input,focus=false){
    try{const value=parseLedgerRate(input.value);if(input.id==='settingsExchangeRate')setFieldError(input.id);return value;}
    catch(error){if(input.id==='settingsExchangeRate')setFieldError(input.id,error.message);else setStatus(error.message);if(focus)input.focus();return null;}
  }
  async function updateExchangeRate(input=$('#settingsExchangeRate')){
    const value=validateExchangeRate(input,true);if(value===null)return false;
    const editingRate=input.id==='settingsExchangeRate'&&settingsRateTouched&&settingsOpenedRate!==null;
    if(editingRate&&value===settingsOpenedRate){revertSettingsRate();return true;}
    const sharedRate=()=>documentSession.snapshot().pendingRemoteState?.state?.exchangeRate??exchangeRate;
    const latestSharedRate=sharedRate();
    if(editingRate&&latestSharedRate!==settingsOpenedRate&&value!==latestSharedRate){
      const choice=await showChoice({
        title:'다른 저장본에서 환율이 변경되었습니다.',
        message:'열었을 때: 1 '+CURRENCY_CODES.quote+' = '+settingsOpenedRate+' '+CURRENCY_CODES.base+'\n최신 공유 환율: 1 '+CURRENCY_CODES.quote+' = '+latestSharedRate+' '+CURRENCY_CODES.base+'\n입력한 환율: 1 '+CURRENCY_CODES.quote+' = '+value+' '+CURRENCY_CODES.base,
        choices:[{label:'취소',value:'cancel'},{label:'최신 환율 사용',value:'remote'},{label:'입력값으로 덮어쓰기',value:'overwrite',className:'action-primary'}]
      });
      if(choice==='remote'){
        // Clean tabs already adopted the shared document. Dirty tabs keep its revision pending.
        const remote=documentSession.snapshot().pendingRemoteState?.state;
        if(remote&&Number.isFinite(remote.exchangeRate)&&remote.exchangeRate!==exchangeRate){
          exchangeRate=remote.exchangeRate;
          exchangeRateUpdated=remote.exchangeRateUpdated||'';
          renderLedger();finishMutation();
        }
        revertSettingsRate();
        return true;
      }
      if(choice!=='overwrite')return false;
      if(sharedRate()!==latestSharedRate){
        setFieldError(input.id,'공유 환율이 다시 변경되었습니다. 확인 후 다시 적용해 주세요.');
        input.focus();return false;
      }
    }
    if(value!==exchangeRate){exchangeRate=value;exchangeRateUpdated=new Date().toISOString();settingsOpenedRate=value;renderLedger();finishMutation();setStatus('환율 변경됨 · 저장되지 않음');}
    return true;
  }
  function csvCell(value){let text=String(value??'');if(/^[=+\-@]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
  function exportExpensesCsv(){const rows=expenses,header=['날짜','내용','카테고리',currencyLabel('krw')+' 금액',currencyLabel('usd')+' 금액','자동 계산 통화','적용 환율'],lines=[header,...rows.map(item=>[item.date,item.name,getCategory(item.categoryId).name,item.amountKrw,item.amountUsd??'',item.amountSource==='usd'?CURRENCY_CODES.base:(item.amountSource==='krw'&&item.amountUsd!==null?CURRENCY_CODES.quote:''),item.appliedExchangeRate??''])].map(row=>row.map(csvCell).join(',')),blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),anchor=document.createElement('a');anchor.href=URL.createObjectURL(blob);anchor.download=EXPORT_BASE_NAME+'_EXPENSES_'+todayLocal()+'.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(anchor.href),2000);setStatus('가계부 '+rows.length+'개 항목을 CSV로 내보냈습니다.');}

function readLedgerState(){return clone({expenses,categories,exchangeRate,exchangeRateUpdated,budgetKrw});}
function restoreLedgerState(state){expenses=clone(state.expenses);categories=clone(state.categories);exchangeRate=state.exchangeRate;exchangeRateUpdated=state.exchangeRateUpdated;budgetKrw=state.budgetKrw;}
function captureExpenseBuffer(){return clone(expenseInput);}
function restoreExpenseBuffer(value){expenseInput={...emptyExpenseInput(),...clone(value||{})};}
function expenseEntryPending(){return expenseAddPending;}
function resetLedgerSelection(){editingCategoryId=null;categoryEditSnapshot=null;editingExpenseId=null;settingsOpenedRate=null;}

function bindLedgerControls(){
$('#categoryCancel').onclick=()=>{$('#categoryDialog').hidden=true;editingCategoryId=null;categoryEditSnapshot=null;};
$('#categorySave').onclick=()=>void saveCategory();
$('#categoryDialog').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input')){event.preventDefault();void saveCategory();}});
['categoryName','expenseEditName'].forEach(id=>$('#'+id).addEventListener('input',()=>setFieldError(id)));
$('#settingsExchangeRate').addEventListener('input',()=>{settingsRateTouched=true;setFieldError('settingsExchangeRate');});
$('#settingsExchangeRate').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();$('#ledgerSettingsClose').click();}});
$('#ledgerSettingsRateRevert').onclick=()=>{revertSettingsRate();$('#settingsExchangeRate').focus();};
$('#ledgerSettingsClose').onclick=()=>{if(isOperationBusy())return;void requireEditor('ledger',async()=>{const before=exchangeRate;if(!await updateExchangeRate())return;$('#ledgerSettingsDialog').hidden=true;settingsOpenedRate=null;if(before===exchangeRate)updateDirtyState();resetInactivityTimer();});};
$('#expenseEditCancel').onclick=()=>{$('#expenseDialog').hidden=true;editingExpenseId=null;expenseEditInput=emptyExpenseInput();};
$('#expenseEditSave').onclick=saveExpenseChanges;
$('#expenseDialog').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input')){event.preventDefault();saveExpenseChanges();}});
document.addEventListener('keydown',event=>{if(isOperationBusy()||event.key!=='Enter'||event.isComposing)return;if(event.target.closest?.('.add-expense')&&event.target.matches('input')){event.preventDefault();addExpense();}});
document.addEventListener('click',event=>{
const entryToggle=event.target.closest('[data-toggle-expense-entry]');if(entryToggle){if(entryToggle.classList.contains('expense-entry-collapse'))setExpenseEntryOpen(false);else setExpenseEntryOpen(!expenseEntryExpanded,{focus:true});return;}
const repeatToggle=event.target.closest('[data-toggle-expense-repeat]');if(repeatToggle){expenseRepeatEntry=!expenseRepeatEntry;repeatToggle.setAttribute('aria-checked',String(expenseRepeatEntry));return;}
if(isOperationBusy())return;
const autoKrwBtn=event.target.closest('[data-auto-krw]');if(autoKrwBtn){enableAutoKrw(autoKrwBtn.dataset.autoKrw==='edit');return;}
if(event.target.closest('#addExpense')){addExpense();return;}
if(event.target.closest('#expenseCsvExport')){exportExpensesCsv();return;}
if(event.target.closest('#settingsAddCategory')){requireEditor('ledger',()=>openCategoryDialog());return;}
const expenseId=event.target.dataset.removeExpense;if(expenseId){deleteExpense(expenseId);return;}
const editExpenseId=event.target.closest('[data-edit-expense]')?.dataset.editExpense;if(editExpenseId){requestExpenseEdit(editExpenseId);return;}
const moveButton=event.target.closest('[data-move-expense]');if(moveButton&&!moveButton.disabled){moveExpense(moveButton.dataset.moveExpense,Number(moveButton.dataset.moveDirection));return;}
const editId=event.target.dataset.categoryEdit;if(editId){requireEditor('ledger',()=>openCategoryDialog(editId));return;}
const deleteId=event.target.dataset.categoryDelete;if(deleteId){requireEditor('ledger',()=>deleteCategory(deleteId));return;}
const icon=event.target.dataset.categoryIcon;if(icon){selectedCategoryIcon=icon;$('#categoryIconPicker').querySelectorAll('button').forEach(button=>{const selected=button.dataset.categoryIcon===icon;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});}
});
document.addEventListener('input',event=>{handleExpenseInput(event);if(event.target.id==='expenseName'&&event.target.value.trim())setExpenseEntryOpen(true);});
document.addEventListener('compositionend',handleExpenseInput);
document.addEventListener('change',event=>{if(event.target.id==='settingsExchangeRate')validateExchangeRate(event.target);});
}

return Object.freeze({clearExpenseEntry,drawExpenseInput,handleExpenseInput,configureCurrencyLabels,getCategory,setExpenseCategoryOptions,formatExpenseDate,renderLedgerAmounts,renderLedger,addExpense,requestExpenseEdit,openExpenseDialog,saveExpenseChanges,moveExpense,deleteExpense,renderIconPicker,openLedgerSettings,openCategoryDialog,saveCategory,deleteCategory,updateExchangeRate,csvCell,exportExpensesCsv,readLedgerState,restoreLedgerState,captureExpenseBuffer,restoreExpenseBuffer,expenseEntryPending,resetLedgerSelection,bindLedgerControls});
}
