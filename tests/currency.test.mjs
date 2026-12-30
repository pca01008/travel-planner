import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadFactory } from './helpers/factories.mjs';
function runtime(base='KRW',quote='JPY',schemaVersion=7) {
  const policy=loadFactory('currency',{schemaVersion,ledger:{currencies:{base,quote}}});
  return {...policy,...loadFactory('ledger',policy)};
}
test('new trip currencies use their actual minor units and exact half-up conversions',()=>{
  const yen=runtime();
  assert.equal(yen.convertLedgerAmount(105,'krw',10),11);
  assert.equal(yen.convertLedgerAmount(100,'usd',9.5),950);
  assert.throws(()=>yen.parseLedgerInput('1.01','usd'),/정수/);
  assert.equal(yen.formatLedgerSum([{amountUsd:100},{amountUsd:2}],'usd'),'¥102');
  assert.deepEqual(JSON.parse(JSON.stringify(yen.summarizeLedgerTotals([
    {amountKrw:10000,amountUsd:null,amountSource:'krw'},
    {amountKrw:950,amountUsd:100,amountSource:'usd'},
    {amountKrw:2050,amountUsd:200,amountSource:'both'}
  ]))),{totalBase:'₩13,000',baseOnlyBase:'₩10,000',quotePaidQuote:'¥300',quotePaidBase:'₩3,000',hasBaseOnly:true,hasQuotePaid:true});
  const eur=runtime('EUR','USD');
  assert.equal(eur.convertLedgerAmount(10,'usd',0.925),9.25);
  assert.equal(eur.parseLedgerInput('9.25','krw'),9.25);
  assert.equal(eur.formatLedgerSum([{amountKrw:9.25}],'krw'),'€9.25');
  const kwd=runtime('KRW','KWD');
  assert.equal(kwd.parseLedgerInput('0.123','usd'),0.123);
  assert.equal(kwd.convertLedgerAmount(1,'krw',4000),0);
  assert.throws(()=>kwd.parseLedgerInput('0.1234','usd'),/3자리/);
  const baseOnlyForm=yen.emptyExpenseInput();baseOnlyForm.krw='15000';baseOnlyForm.krwAuto=false;
  assert.deepEqual(JSON.parse(JSON.stringify(yen.calculateExpenseInput(baseOnlyForm,10).money)),{amountKrw:15000,amountUsd:null,amountSource:'krw',appliedExchangeRate:null});
  assert.equal(yen.formatLedgerSum([{amountKrw:15000,amountUsd:null},{amountKrw:1000,amountUsd:100}],'usd'),'¥100');
});
test('Bali preserves whole rupiah payments, half-up won rounding and the original rate',()=>{
  const bali=runtime('KRW','IDR');
  const form=usd=>({...bali.emptyExpenseInput(),usd});
  const quote=usd=>bali.calculateExpenseInput(form(usd),0.09);
  assert.equal(quote('5').money.amountKrw,0);
  assert.equal(quote('50').money.amountKrw,5);
  assert.match(quote('100.50').errors.usd,/정수/);
  const original=quote('100,050').money;
  assert.deepEqual({...original},{amountSource:'usd',amountKrw:9005,amountUsd:100050,appliedExchangeRate:0.09});
  const unchanged=bali.calculateExpenseInput({...form('100050'),original},0.12);
  assert.deepEqual({...unchanged.money},{...original});
  const manual=bali.calculateExpenseInput({...form('25000'),krw:'2250'},0.12).money;
  const baseOnly=bali.calculateExpenseInput({...form(''),krw:'5000'},0.12).money;
  const totals=bali.summarizeLedgerTotals([original,manual,baseOnly]);
  assert.equal(totals.totalBase,'₩16,255');
  assert.equal(totals.quotePaidBase,'₩11,255');
  assert.equal(totals.quotePaidQuote,'IDR125,050');
  const stamp={schemaVersion:7,...bali.currencyMetadata()};
  assert.doesNotThrow(()=>bali.assertCurrencyPair(stamp));
  assert.throws(()=>runtime('KRW','USD',6).assertCurrencyPair(stamp),{code:'DOCUMENT_CURRENCY'});
});

test('currency mismatch cannot reinterpret old data, drafts, or offline imports',()=>{
  const yen=runtime();
  assert.throws(()=>yen.assertCurrencyPair({schemaVersion:6}),{code:'DOCUMENT_CURRENCY'});
  assert.throws(()=>yen.assertCurrencyPair({schemaVersion:6,currencyCodes:{base:'KRW',quote:'JPY'}}),{code:'DOCUMENT_CURRENCY'});
  assert.throws(()=>yen.assertCurrencyPair({schemaVersion:7}),{code:'DOCUMENT_CURRENCY'});
  assert.throws(()=>yen.assertCurrencyPair({schemaVersion:7,currencyCodes:{base:'JPY',quote:'KRW'}}),{code:'DOCUMENT_CURRENCY'});
  assert.doesNotThrow(()=>yen.assertCurrencyPair({schemaVersion:7,currencyCodes:{base:'KRW',quote:'JPY'}}));
  assert.deepEqual(JSON.parse(JSON.stringify(yen.currencyMetadata())),{currencyCodes:{base:'KRW',quote:'JPY'}});
  const legacy=runtime('KRW','USD',6);
  assert.doesNotThrow(()=>legacy.assertCurrencyPair({schemaVersion:5}));
  assert.equal(JSON.stringify(legacy.currencyMetadata()),'{}');
  assert.throws(()=>runtime('KRW','JPY',6),/schemaVersion 7/);
  assert.throws(()=>runtime('JPY','JPY'),/통화 코드/);
  assert.throws(()=>runtime('XYZ','USD'),/통화 코드/);
});
