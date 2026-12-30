/** Immutable currency policy; historical amount slots keep their names. */
function createCurrencyPolicy(CONFIG) {
  // Storage slots keep their historical krw/usd names. Schema 7 binds them to
  // explicit base/quote codes; schema 6 always means KRW/USD.
  function createLedgerCurrencies(config) {
    const pair=config.ledger?.currencies||{base:'KRW',quote:'USD'};
    const codes=[pair.base,pair.quote];
    if(codes.some(code=>!Intl.supportedValuesOf('currency').includes(code))||codes[0]===codes[1])throw new Error('서로 다른 올바른 통화 코드를 설정해 주세요.');
    if(Number(config.schemaVersion)<7&&(codes[0]!=='KRW'||codes[1]!=='USD'))throw new Error('다른 통화는 새 여행의 schemaVersion 7 설정을 사용해 주세요.');
    const labels={KRW:'원화',USD:'달러',JPY:'엔화',EUR:'유로',GBP:'파운드',CNY:'위안',IDR:'루피아'};
    return Object.fromEntries(codes.map((code,index)=>{
      const formatter=new Intl.NumberFormat('en-US',{style:'currency',currency:code});
      const digits=formatter.resolvedOptions().maximumFractionDigits;
      return [index?'usd':'krw',{code,label:labels[code]||new Intl.DisplayNames([config.locale||'ko-KR'],{type:'currency'}).of(code),
        symbol:code==='KRW'?'₩':formatter.formatToParts(0).find(part=>part.type==='currency').value,
        digits,scale:10n**BigInt(digits)}];
    }));
  }
  const LEDGER_CURRENCIES=createLedgerCurrencies(CONFIG);
  const CURRENCY_CODES={base:LEDGER_CURRENCIES.krw.code,quote:LEDGER_CURRENCIES.usd.code};
  function currencyMetadata(){return Number(CONFIG.schemaVersion)>=7?{currencyCodes:{...CURRENCY_CODES}}:{};}
  function assertCurrencyPair(raw){
    // Even a matching stamp cannot change the meaning of pre-7 amounts.
    const legacy=Number(raw?.schemaVersion??0)<7;
    const codes=raw?.currencyCodes??(legacy?{base:'KRW',quote:'USD'}:null);
    if(!codes||codes.base!==CURRENCY_CODES.base||codes.quote!==CURRENCY_CODES.quote||
        (legacy&&(codes.base!=='KRW'||codes.quote!=='USD'))){
      const error=new Error('저장본과 여행 설정의 통화가 다릅니다. 기존 통화를 복구하거나 새 여행으로 시작해 주세요.');
      error.code='DOCUMENT_CURRENCY';throw error;
    }
  }
  function currencyLabel(slot){return LEDGER_CURRENCIES[slot].label;}
  function formatCurrencyMinor(minor,slot){
    const {symbol,digits,scale}=LEDGER_CURRENCIES[slot];
    return symbol+(minor/scale).toLocaleString(slot==='krw'?'ko-KR':'en-US')+(digits?'.'+String(minor%scale).padStart(digits,'0'):'');
  }



return Object.freeze({createLedgerCurrencies,currencyMetadata,assertCurrencyPair,currencyLabel,formatCurrencyMinor,LEDGER_CURRENCIES,CURRENCY_CODES});
}
