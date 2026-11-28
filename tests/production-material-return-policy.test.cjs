const { test }=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const p=import(pathToFileURL(path.resolve(__dirname,'../modules/production/material-return-policy.ts')).href);
const kitLines=[
  {id:'kit_line_001',itemId:'item_001',batchId:'batch_001',unit:'PIECE',quantity:'103'},
  {id:'kit_line_002',itemId:'item_002',batchId:'batch_002',unit:'METER',quantity:'100.5000'},
];
const r=(id,used,scrap,remaining)=>({kitLineId:id,consumedQuantity:used,scrapQuantity:scrap,observedRemaining:remaining});
const route=[{id:'route_001',sequence:1},{id:'route_002',sequence:2}];
const stages=[
  {sequence:1,routingStepId:'route_001',handoffStatus:'VERIFIED',reports:[{status:'VERIFIED',lines:[r('kit_line_001','60','1','42'),r('kit_line_002','60.1','0.5','39.9')]}]},
  {sequence:2,routingStepId:'route_002',handoffStatus:'VERIFIED',reports:[{status:'VERIFIED',lines:[r('kit_line_001','40','1','1'),r('kit_line_002','39.1234','0.2766','0.5')]}]},
];
const base=()=>({kitStatus:'ACCEPTED',kitLines,route,stages});
test('verified chain calculates only physically confirmed remainder in both units',async()=>{
  const policy=await p;
  const result=policy.verifiedReturnable(base());
  assert.deepEqual(result.map(x=>x.quantity),['1','0.5']);
  assert.equal(result[1].sourceBatchId,'batch_002');
  assert.deepEqual(policy.assertExactReturn(result,[{kitLineId:'kit_line_001',quantity:'1.0000'},{kitLineId:'kit_line_002',quantity:'0.5000'}]),[{kitLineId:'kit_line_001',quantity:'1'},{kitLineId:'kit_line_002',quantity:'0.5'}]);
});
test('blocks incomplete stations, unsigned reports and mixed routing',async()=>{
  const policy=await p;
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:stages.slice(0,1)}),/تمام ایستگاه/);
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[stages[0],{...stages[1],handoffStatus:'ACCEPTED'}]}),/تأیید نشده/);
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[stages[0],{...stages[1],reports:[]}]}),/گزارش مصرف/);
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[stages[0],{...stages[1],routingStepId:'wrong_002'}]}),/مغایرت/);
  assert.throws(()=>policy.verifiedReturnable({...base(),kitStatus:'PREPARED'}),/تحویل/);
});
test('prevents mismatched signed physical observations and overuse',async()=>{
  const policy=await p;
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[{...stages[0],reports:[{status:'VERIFIED',lines:[r('kit_line_001','60','1','44'),r('kit_line_002','60.1','0.5','39.9')]}]},stages[1]]}),/مغایرت/);
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[stages[0],{...stages[1],reports:[{status:'VERIFIED',lines:[r('kit_line_001','43','0','0'),r('kit_line_002','39.1234','0.2766','0.5')]}]}]}),/مغایرت/);
  assert.throws(()=>policy.verifiedReturnable({...base(),stages:[stages[0],{...stages[1],reports:[{status:'VERIFIED',lines:[r('kit_line_001','40','1','1'),r('kit_line_001','0','0','0')]}]}]}),/ناقص|تکراری/);
});
test('requires all lines and exactly signed return; no hidden shortage or phantom surplus',async()=>{
  const policy=await p, rem=policy.verifiedReturnable(base());
  assert.throws(()=>policy.assertExactReturn(rem,[{kitLineId:'kit_line_001',quantity:'1'}]),/تمام/);
  assert.throws(()=>policy.assertExactReturn(rem,[{kitLineId:'kit_line_001',quantity:'0'},{kitLineId:'kit_line_002',quantity:'0.5'}]),/برابر/);
  assert.throws(()=>policy.assertExactReturn(rem,[{kitLineId:'kit_line_001',quantity:'2'},{kitLineId:'kit_line_002',quantity:'0.5'}]),/برابر/);
  assert.throws(()=>policy.assertExactReturn(rem,[{kitLineId:'kit_line_001',quantity:'1.5'},{kitLineId:'kit_line_002',quantity:'0.5'}]),/شمارشی/);
  assert.throws(()=>policy.assertExactReturn(rem,[{kitLineId:'kit_line_001',quantity:'1e0'},{kitLineId:'kit_line_002',quantity:'0.5'}]),/معتبر/);
  assert.throws(()=>policy.assertExactReturn([{kitLineId:'kit_line_001',quantity:'0',unit:'PIECE'}],[{kitLineId:'kit_line_001',quantity:'0'}]),/صفر/);
});
test('request and decision strictly validate fields, QR and identity',async()=>{
  const policy=await p;
  const qr='RET-0af0b4d7-7b5e-4ed7-874b-bdde3d2a7544';
  const req={kitId:'kit_12345',destinationLocationId:'location_12345',note:'بسته‌ها جدا و شمارش شدند',lines:[{kitLineId:'kit_line_001',quantity:'1'}]};
  assert.deepEqual(policy.parseReturnRequest(req),req);
  assert.throws(()=>policy.parseReturnRequest({...req,hidden:true}),/ناشناس/);
  assert.throws(()=>policy.parseReturnRequest({...req,lines:[...req.lines,...req.lines]}),/تکراری/);
  assert.deepEqual(policy.parseReturnDecision({decision:'RECEIVED',qrCode:qr,note:'دریافت فیزیکی تأیید شد',lines:req.lines}).decision,'RECEIVED');
  assert.throws(()=>policy.parseReturnDecision({decision:'RECEIVED',qrCode:'bad-code',note:'ok',lines:req.lines}),/QR/);
  assert.throws(()=>policy.parseReturnDecision({decision:'APPROVED',qrCode:qr,note:'yes',lines:req.lines}),/نتیجه/);
  assert.throws(()=>policy.parseReturnDecision({decision:'RECEIVED',qrCode:qr,note:'',lines:req.lines}),/خالی/);
});
