function createExportsController({$,CONFIG,EXPORT_BASE_NAME,TRANSIENT_MARKUP_SELECTOR,blobToDataUrl,captureState,captureView,clonePageForExport,currentOperationSignal,fetchAsDataUrl,isOperationBusy,isOperationCancelled,normalizeState,photoResources,setOperationBusy,setStatus,showChoice,showDialog,todayLocal}) {
  function stripTransient(root,keepView=false){
    stripScheduleFieldEditing(root);
    root.querySelectorAll('#draftStorageWarning,'+TRANSIENT_MARKUP_SELECTOR).forEach(el=>{
      if(!keepView||!el.matches('.prep-progress,.check-group-label,.schedule-kind-badge'))el.remove();
    });
    root.querySelectorAll('[contenteditable]').forEach(el=>el.setAttribute('contenteditable','false'));
  }

  async function embedPhotos(state,{strict=true}={}){
    const normalized=normalizeState(state),template=document.createElement('template');template.innerHTML=normalized.html;const failures=[],photos=Array.from(template.content.querySelectorAll('.schedule-photo'));
    for(let i=0;i<photos.length;i++){
      if(isOperationCancelled())throw new Error('내보내기가 취소되었습니다.');
      const figure=photos[i],img=figure.querySelector('img'),thumb=img?.src,full=img?.dataset.fullUrl||thumb;if(!img||!full)continue;
      setStatus('사진 포함 '+(i+1)+'/'+photos.length);
      try{
        const fullData=await fetchAsDataUrl(full);if(isOperationCancelled())throw new Error('내보내기가 취소되었습니다.');
        const thumbData=!thumb||thumb===full?fullData:await fetchAsDataUrl(thumb);if(isOperationCancelled())throw new Error('내보내기가 취소되었습니다.');
        photoResources.embedResource(img,'full',full,fullData);photoResources.embedResource(img,'thumb',thumb,thumbData);
        img.src=thumbData;img.dataset.fullUrl=fullData;
        // The bytes are saved in this file. Import marks local images for upload again.
        delete figure.dataset.staged;delete figure.dataset.fullPath;delete figure.dataset.thumbPath;
      }catch(error){
        if(isOperationCancelled())throw error;
        failures.push((img.alt||'사진')+' · '+error.message);if(strict)throw error;
        if(img.src)img.src=new URL(img.src,location.href).href;if(img.dataset.fullUrl)img.dataset.fullUrl=new URL(img.dataset.fullUrl,location.href).href;
      }
    }
    normalized.html=template.innerHTML;return {state:normalized,failures};
  }
  function downloadHtml(source,name){const blob=new Blob([source],{type:'text/html;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
  function resetArtifactTheme(root){
    // Never copy the author's personal preference into a shared/exported document.
    root.removeAttribute('data-theme');root.removeAttribute('data-theme-preference');
    root.querySelector('meta[name="color-scheme"]').content='only light';
    root.querySelector('meta[name="theme-color"]').content=root.dataset.themeColorLight||'#142b3d';
    root.querySelectorAll('input[name="themePreference"]').forEach(input=>input.removeAttribute('checked'));
    const menu=root.querySelector('#themeMenu');if(menu)menu.hidden=true;
    root.querySelector('#themeToggle')?.setAttribute('aria-expanded','false');
    const toolsMenu=root.querySelector('#toolsMenu');if(toolsMenu)toolsMenu.hidden=true;
    root.querySelector('#toolsToggle')?.setAttribute('aria-expanded','false');
    const status=root.querySelector('#themeStorageStatus');if(status){status.hidden=true;status.textContent='';}
    root.querySelector('#themeToggle')?.removeAttribute('data-applied-theme');
    root.querySelector('#themeToggle svg')?.replaceChildren();
  }
  function embedTripConfig(root){const external=root.querySelector('#tripConfigScript,script[src$="trip-config.js"]');if(!external)return;const inline=document.createElement('script');inline.id='embeddedTripConfig';inline.textContent='window.TRIP_CONFIG='+JSON.stringify(CONFIG).replace(/</g,'\\u003c')+';';external.replaceWith(inline);}

  function cloneFile(type){
    const root=clonePageForExport();
    resetArtifactTheme(root);
    root.dataset.artifactType=type;
    root.dataset.exportView=JSON.stringify(captureView());
    root.querySelectorAll('meta[property^="og:"],#pwaRegistration,#tripFontPreload,link[rel="manifest"],link[rel="icon"],link[rel="apple-touch-icon"],script[src*="supabase"]').forEach(el=>el.remove());
    const label=document.createElement('span');
    label.className='trip-list-link file-label';
    label.textContent=type==='editable'?'오프라인 작업본':'읽기 전용';
    root.querySelector('.trip-list-link').replaceWith(label);
    const main=root.querySelector('main');
    main.hidden=false;
    main.style.removeProperty('min-height');
    root.querySelector('#timetableView').hidden=true;
    root.querySelectorAll('#timetableGrid,#timetableOverviewGrid,#timetableStart,#timetableSummary,.sidebar-pending,#pendingSummary,#previewLabel').forEach(el=>el.replaceChildren());
    root.querySelectorAll('.sidebar-pending,#pendingSummary').forEach(el=>el.hidden=true);
    return root;
  }

  async function embedAppearance(root){
    const style=root.querySelector('#trip-app-styles'),missing=[];
    // Only embed these three application assets. Photo failures have a separate policy.
    const assets=[
      [/@font-face\s*\{[^}]+\}/,'font/woff2','글꼴'],
      [/--header-cover:\s*url\("[^"]+"\);/,'image/webp','표지','coverMissing'],
      [/--header-mark:\s*url\("[^"]+"\);/,'image/png','아이콘','markMissing']
    ];
    let css=style.textContent;
    const signal=currentOperationSignal();
    for(const [pattern,mime,label,flag] of assets){
      const rule=css.match(pattern)?.[0],source=rule?.match(/url\("([^"]+)"\)/)?.[1];
      if(!source||source.startsWith('data:'))continue;
      if(isOperationCancelled())throw new Error('내보내기가 취소되었습니다.');
      const controller=new AbortController(),abort=()=>controller.abort(),timeout=setTimeout(abort,8000);
      signal?.addEventListener('abort',abort,{once:true});
      try{
        const response=await fetch(new URL(source,document.baseURI),{signal:controller.signal});
        if(!response.ok)throw new Error(label+' HTTP '+response.status);
        const bytes=await response.arrayBuffer();
        if(!bytes.byteLength)throw new Error(label+' 파일이 비어 있습니다.');
        const data=await blobToDataUrl(new Blob([bytes],{type:mime}));
        css=css.replace(rule,()=>rule.replace(source,data));
      }catch(error){
        if(isOperationCancelled())throw error;
        if(flag)root.dataset[flag]='true';
        css=css.replace(rule,'');
        missing.push(label);
      }finally{
        clearTimeout(timeout);
        signal?.removeEventListener('abort',abort);
      }
    }
    if(isOperationCancelled())throw new Error('내보내기가 취소되었습니다.');
    style.textContent=css;
    return missing.length?' · '+missing.join(', ')+' 제외':'';
  }
  async function exportOfflineHtml(sourceState=captureState()) {
    if(isOperationBusy())return false;setOperationBusy(true,{cancelable:true,status:'오프라인 작업본 준비 중'});
    try {
      const cloneDoc=cloneFile('editable');
      const {state}=await embedPhotos(sourceState);
      cloneDoc.dataset.offline='true';cloneDoc.dataset.offlineId=Date.now().toString(36);
      const cloneBody=cloneDoc.querySelector('body'),cloneMain=cloneDoc.querySelector('main'),cloneLoading=cloneDoc.querySelector('#appLoading');
      cloneBody.className='viewing offline-mode hydrating';cloneMain.innerHTML=state.html;cloneMain.setAttribute('aria-busy','true');
      if(cloneLoading){cloneLoading.hidden=false;cloneLoading.removeAttribute('aria-hidden');}
      cloneDoc.querySelector('#offlineEmbeddedState').textContent=JSON.stringify(state).replace(/</g,'\\u003c');
      embedTripConfig(cloneDoc);stripTransient(cloneDoc);
      const notice=await embedAppearance(cloneDoc);
      const source='<!doctype html>\n'+cloneDoc.outerHTML,size=new Blob([source]).size;
      if(size>100*1024*1024){const choice=await showChoice({title:'오프라인 파일이 큽니다.',message:'사진을 포함한 파일 크기가 약 '+Math.ceil(size/1024/1024)+'MB입니다. 기기에 따라 열고 저장하는 데 시간이 걸릴 수 있습니다.',choices:[{label:'취소',value:'cancel'},{label:'계속 다운로드',value:'continue',className:'action-primary'}]});if(choice!=='continue'){setStatus('오프라인 작업본 생성을 취소했습니다.');return false;}}
      downloadHtml(source,EXPORT_BASE_NAME+'_EDITABLE_'+todayLocal()+'.html');setStatus('오프라인 작업본을 만들었습니다.'+notice);
      return true;
    } catch(error) {console.error(error);if(isOperationCancelled()){setStatus('오프라인 작업본 생성을 취소했습니다.');return false;}setStatus('오프라인 작업본 생성 실패');await showChoice({title:'오프라인 작업본 생성 실패',message:error.message||'사진을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.',choices:[{label:'확인',value:'ok',className:'action-primary'}]});return false;}
    finally{const status=$('#status').textContent;setOperationBusy(false);setStatus(status);}
  }

  function prepareReader(root,state){
    const {locale,tripStart,tripEnd,progress,clocks,days}=CONFIG;
    const settings=root.querySelector('#offlineEmbeddedState');
    settings.id='readerSettings';
    settings.textContent=JSON.stringify({locale,tripStart,tripEnd,progress,clocks,days:days.map(({date})=>({date}))}).replace(/</g,'\\u003c');
    root.querySelectorAll('script:not(#readerSettings,#tripViews,#tripThemeBootstrap,#tripThemeControls)').forEach(el=>el.remove());
    root.dataset.offline='false';
    delete root.dataset.offlineId;
    delete root.dataset.storageKey;
    root.querySelector('body').className='viewing';
    root.querySelectorAll('[role="dialog"]:not(#photoViewer,#timetableDetail),#moneyPanelTemplate,#previewBanner,#appLoading,#expenseCsvExport,.expense-entry,.category-manager,.expense-actions,.sidebar-pending').forEach(el=>el.remove());
    root.querySelector('.editor-bar').innerHTML='<button class="primary" id="readerPrint" type="button">인쇄</button><span class="chip" id="status">'+todayLocal()+' 생성</span>';
    root.querySelector('.sidebar-status').textContent='읽기 전용';
    stripTransient(root,true);
    root.querySelectorAll('main input,main select').forEach(control=>control.disabled=true);
    root.querySelector('#exchangeRate').setAttribute('value',String(state.exchangeRate));
    root.querySelectorAll('.prepday .checklist input[type="checkbox"]').forEach((input,index)=>{
      input.toggleAttribute('checked',Boolean(state.checks?.[index]));
    });
    // Static fallback when JavaScript is disabled. Navigation resets these on startup.
    root.querySelectorAll('main .panel.day').forEach(panel=>panel.removeAttribute('aria-hidden'));
    root.querySelectorAll('.prepday [data-filter-hidden]').forEach(el=>el.removeAttribute('data-filter-hidden'));
  }

  async function exportStaticHtml(){
    if(isOperationBusy())return;setOperationBusy(true,{cancelable:true,status:'인쇄·공유용 사본 준비 중'});
    try{
      const state=captureState(),root=cloneFile('readonly');
      prepareReader(root,state);
      const embedded=await embedPhotos(state,{strict:false}),template=document.createElement('template');
      template.innerHTML=embedded.state.html;
      const photos=new Map(Array.from(template.content.querySelectorAll('.schedule-photo'),figure=>[figure.dataset.photoId,figure.querySelector('img')]));
      root.querySelectorAll('main .schedule-photo').forEach(figure=>{
        delete figure.dataset.staged;
        const source=photos.get(figure.dataset.photoId),img=figure.querySelector('img');
        if(!source||!img)return;
        img.src=source.src;
        img.dataset.fullUrl=source.dataset.fullUrl||source.src;
      });
      const notice=await embedAppearance(root);
      downloadHtml('<!doctype html>\n'+root.outerHTML,EXPORT_BASE_NAME+'_VIEW_ONLY_'+todayLocal()+'.html');
      setStatus((embedded.failures.length?'공유용 사본 생성 · '+embedded.failures.length+'개 사진은 온라인 주소 사용':'사진 포함 공유용 사본 생성 완료')+notice);
    }catch(error){console.error(error);if(isOperationCancelled()){setStatus('인쇄·공유용 사본 생성을 취소했습니다.');return;}setStatus('인쇄·공유용 사본 생성 실패');await showChoice({title:'사본을 만들지 못했습니다.',message:error.message,choices:[{label:'확인',value:'ok',className:'action-primary'}]});}
    finally{const status=$('#status').textContent;setOperationBusy(false);setStatus(status);}
  }

function bindExportsControls(){
$('#exportMenuBtn').onclick=()=>showDialog($('#exportDialog'));
$('#exportBtn').onclick=()=>{$('#exportDialog').hidden=true;void exportStaticHtml();};
$('#offlineExportBtn').onclick=()=>{$('#exportDialog').hidden=true;void exportOfflineHtml();};
$('#exportCancel').onclick=()=>$('#exportDialog').hidden=true;
}

return Object.freeze({stripTransient,embedPhotos,exportOfflineHtml,exportStaticHtml,bindExportsControls});
}
