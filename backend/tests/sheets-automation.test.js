const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const code = fs.readFileSync(__dirname + '/../../google-apps-script/Code.gs', 'utf8');
function fixture() {
  const props = { WEBSITE_SHEET_ID:'main', CBG_SHEET_ID:'main', RESTAURANT_SHEET_ID:'main',
    CRM_SYNC_URL:'https://example.org/crm/backend/integrations/google-sheets/sync', CRM_SYNC_TOKEN:'x'.repeat(40) };
  const books = {main:[], extra:[]}, calls=[], triggers=[];
  function add(name, book='main') {
    const rows=[['Name','Phone']];
    const id=books[book].length;
    books[book].push({getName:()=>name,getSheetId:()=>id,getLastRow:()=>rows.length,
      getLastColumn:()=>rows[0].length,getMaxColumns:()=>50,hideColumns(){},
      getRange(r,c,n=1,m=1){
        const write = values => values.forEach((row,i)=>row.forEach((v,j)=>rows[r-1+i][c-1+j]=v));
        return {setValues:write,setValue:v=>write([[v]]),
          getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>rows[r-1+i][c-1+j]??''))};
      }});
    return rows;
  }
  const leads=add('Leads'); const restaurant=add('restaurant'),cbg=add('cbg');
  const ctx = vm.createContext({
    console:{log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    SpreadsheetApp:{flush(){},openById:id=>({getSheets:()=>books[id],getSheetByName:n=>books[id].find(s=>s.getName()===n)})},
    ScriptApp:{getProjectTriggers:()=>triggers.slice(),deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),
      newTrigger:name=>({timeBased(){return this},everyMinutes(n){assert.equal(n,5);return this},
        create(){triggers.push({getHandlerFunction:()=>name})}})},
    Utilities:{getUuid:crypto.randomUUID,DigestAlgorithm:{},Charset:{},
      computeDigest:(_,v)=>crypto.createHash('sha256').update(v).digest()},
    UrlFetchApp:{fetch(url,opt){
      const {records}=JSON.parse(opt.payload); calls.push(records);
      if(ctx.fail===calls.length) throw Error('timeout');
      const syncedSourceKeys=records.filter(r=>r.raw.Name||r.raw.full_name).map(r=>r.sourceKey);
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({data:{syncedSourceKeys}})};
    }}
  });
  vm.runInContext(code,ctx);
  return {restaurant,cbg,ctx,props,calls,leads,add,triggers};
}
test('one timer, new lead, unchanged run and stable edit identity',()=>{
  const {ctx,calls,leads,triggers}=fixture();
  ctx.setupSyncTrigger();ctx.setupSyncTrigger();assert.equal(triggers.length,1);
  leads.push(['Example','111']);ctx.syncAllSheets();ctx.syncAllSheets();
  assert.equal(calls.length,1);leads[1][1]='222';ctx.syncAllSheets();
  assert.equal(calls[1][0].sourceKey,calls[0][0].sourceKey);
  assert.equal(calls[1][0].raw.Phone,'222');
});
test('discovers opted-in tabs once and ignores unrelated tabs',()=>{
  const {ctx,calls,props,add}=fixture();
  ctx.syncAllSheets();add('CRM - Biogas').push(['A']);add('Payroll').push(['B']);
  add('CRM - Plastic Recycling','extra').push(['C']);ctx.syncAllSheets();
  assert.equal(calls.length,1);assert.equal(calls[0][0].defaultServiceType,'Biogas');
  props.EXTRA_SHEET_IDS='extra,main';ctx.syncAllSheets();
  assert.equal(calls.length,2);assert.equal(calls[1][0].raw.Name,'C');
});
test('timeout retries only unfinished batch with identical key',()=>{
  const {ctx,calls,leads}=fixture();
  for(let i=0;i<101;i++) leads.push(['Test '+i]);
  ctx.fail=2;assert.throws(()=>ctx.syncAllSheets(),/incomplete/);ctx.syncAllSheets();
  assert.deepEqual(calls.map(c=>c.length),[100,1,1]);
  assert.equal(calls[1][0].sourceKey,calls[2][0].sourceKey);
});
test('unacknowledged rows retry after correction',()=>{
  const {ctx,calls,leads}=fixture();leads.push(['Good'],['','123']);
  assert.throws(()=>ctx.syncAllSheets(),/incomplete/);leads[2][0]='Fixed';ctx.syncAllSheets();
  assert.equal(calls[1].length,1);assert.equal(calls[1][0].raw.Name,'Fixed');
});
test('Meta data before header, duplicated CBG headers and notes are handled without moving leads',()=>{
  const {ctx,calls,restaurant,cbg}=fixture();
  const meta=(id)=>{const row=Array(18).fill('');row[0]='l:'+id;row[13]='Example';row[14]='p:+123';return row};
  restaurant[0]=meta(123);restaurant.push(meta(124),meta(125));
  const head=meta(0);head[0]='id';head[13]='full_name';head[14]='phone_number';restaurant.push(head);
  cbg[0]=Array(18).fill('');cbg[0][0]='Lead ID';cbg[0][13]='Name';cbg[0][2]='Name';
  const notes=Array(18).fill('');notes[16]='Note';cbg.push(meta(555),notes);
  ctx.syncAllSheets();ctx.syncAllSheets();
  assert.deepEqual(calls.flat().map(r=>r.metaLeadId).sort(),['123','124','125','555']);
  assert.ok(calls.flat().every(r=>r.raw.phone_number==='+123'));
  assert.equal(restaurant[0][0],'l:123');assert.equal(restaurant[3][0],'id');
});
