const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const geo={};vm.runInNewContext(compile(read('modules/attendance/mobile-geofence-policy.ts')),{exports:geo});
test('independent limits accept both exact boundaries and reject each overflow',()=>{
 for(const [d,a,ok] of [[15,20,true],[15,35,true],[50,50,true],[50.01,1,false],[1,50.01,false],[0,0,false],[0,NaN,false],[0,Infinity,false],[-1,1,false]]) assert.equal(geo.geofenceAllows(d,a,50),ok,`${d}/${a}`);
 assert.equal(geo.geofenceAllows(26,20,25),false);assert.equal(geo.geofenceAllows(51,1,100),false);
});
test('actual verification body parser accepts 50m accuracy and rejects stale or invalid GPS',()=>{
 const s=read('app/api/attendance/challenges/[challengeId]/verify/route.ts');
 const block=s.slice(s.indexOf('class VerifyError'),s.indexOf('async function failChallenge'));
 assert.ok(block.includes('function parseBody'));
 const exports={};vm.runInNewContext(compile(block+'\nexport { parseBody };'),{exports,...geo,isPlainObject:x=>!!x&&typeof x==='object'&&!Array.isArray(x)});
 const body={nonce:'n'.repeat(32),latitude:35,longitude:51,accuracyMeters:50,gpsTimestamp:Date.now(),liveSessionToken:'t'.repeat(32)};
 assert.equal(exports.parseBody(body).accuracyMeters,50);
 for(const patch of [{accuracyMeters:50.001},{accuracyMeters:0},{accuracyMeters:NaN},{accuracyMeters:'50'},{gpsTimestamp:Date.now()-11000},{latitude:91}]) assert.throws(()=>exports.parseBody({...body,...patch}));
 assert.match(s,/geofenceAllows\(distance, body\.accuracyMeters, radius\)/);
});
test('both capture clients use shared accuracy checks and location UI supports 50m',()=>{
 const local=read('components/attendance/local-mobile-attendance.tsx');
 assert.match(local,/validGpsAccuracy\(initialPosition\.coords\.accuracy\)/);assert.match(local,/validGpsAccuracy\(p\.accuracyMeters\)/);assert.match(local,/freshGps\(p\.timestamp, Date\.now\(\)\)/);
 const legacy=read('components/attendance/mobile-attendance.tsx');assert.match(legacy,/validGpsAccuracy\(p\.accuracyMeters\)/);
 const form=read('components/attendance/attendance-locations.tsx');assert.match(form,/max=\{COMPANY_RADIUS_METERS\}/);assert.match(form,/useState\(String\(COMPANY_RADIUS_METERS\)\)/);
});
