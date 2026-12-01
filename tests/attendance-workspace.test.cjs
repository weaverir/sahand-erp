const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function load(p,mocks={}) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(read(p),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,Response,require:n=>{assert.ok(n in mocks,n);return mocks[n];}});
  return exports;
}
const geo=load('modules/attendance/mobile-geofence-policy.ts');
const policy=load('modules/attendance/location-config-policy.ts',{'./mobile-geofence-policy':geo});
const coords={latitude:35.7,longitude:51.4,radius:50};
test('validates coordinates and rejects out of range, strings, null, fractional or excessive radius',()=>{
  assert.equal(policy.parseLocationCoordinates(coords).geofenceRadiusMeters,50);
  for(const v of [{latitude:91},{longitude:181},{latitude:NaN},{longitude:null},{latitude:'35'},{radius:51},{radius:0},{radius:1.5},{radius:'25'}]) assert.equal(policy.parseLocationCoordinates({...coords,...v}),null);
  assert.equal(geo.geofenceAllows(20,6,25),true);
  assert.equal(geo.geofenceAllows(20,5,25),true);
});
function fixture({allow=true,active=true}={}){
  const before={id:'loc',code:'HQ',name:'office',status:active?'ACTIVE':'INACTIVE',latitude:null,longitude:null,geofenceRadiusMeters:50,geofenceEnabled:true,updatedAt:new Date('2026-12-01T00:00:00Z')};
  const audit=[];let writes=0;
  const db={organizationLocation:{findUnique:async()=>before,update:async({data})=>{writes++;return {...before,...data,updatedAt:new Date('2026-12-01T00:01:00Z')};},create:async({data})=>{writes++;return {...before,...data,id:'new',status:'ACTIVE'};}},organizationAuditLog:{create:async({data})=>audit.push(data)}};
  db.$transaction=async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(db);};
  const route=load('app/api/organization/attendance-locations/route.ts',{'@/libs/prisma':{prisma:db},'@/modules/attendance/location-config-policy':policy,'@/modules/auth/auth.middleware':{assertSameOriginRequest:r=>{if(r.headers.get('origin')!==r.nextUrl.origin)throw Object.assign(new Error('origin'),{statusCode:403});},authorizeGlobalRequest:async(_r,k)=>{assert.equal(k,'organization.locations.manage');if(!allow)throw Object.assign(new Error('denied'),{statusCode:403});return {user:{id:'manager'}};}}});
  const body={id:'loc',revision:before.updatedAt.toISOString(),...coords};
  function request(b=body,url='https://192.168.1.87:3000/api/organization/attendance-locations',origin=new URL(url).origin){const r=new Request(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(b)});r.nextUrl=new URL(url);return r;}
  return {route,body,request,audit,count:()=>writes};
}
test('server rejects scoped or unauthorized requests, wrong origin, insecure transport and invalid settings',async()=>{
 const denied=fixture({allow:false});assert.equal((await denied.route.POST(denied.request())).status,403);assert.equal(denied.count(),0);
 const f=fixture();assert.equal((await f.route.POST(f.request(f.body,undefined,'https://evil.invalid'))).status,403);assert.equal((await f.route.POST(f.request(f.body,'http://192.168.1.87:3000/x'))).status,403);assert.equal((await f.route.POST(f.request({...f.body,radius:51}))).status,400);assert.equal(f.count(),0);
});
test('geofence change is audited and stale or inactive locations are rejected',async()=>{
 const f=fixture();assert.equal((await f.route.POST(f.request({...f.body,revision:'old'}))).status,409);assert.equal(f.count(),0);
 const r=await f.route.POST(f.request());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store, private');assert.equal(f.count(),1);assert.equal(f.audit[0].action,'ATTENDANCE_GEOFENCE_UPDATED');assert.equal(f.audit[0].afterData.geofenceRadiusMeters,50);
 const inactive=fixture({active:false});assert.equal((await inactive.route.POST(inactive.request())).status,409);assert.equal(inactive.count(),0);
});
test('creating a new location does not alter assignment, unit or attendance records',async()=>{
 const f=fixture();assert.equal((await f.route.POST(f.request({id:null,revision:null,code:'FACTORY',name:'Factory',...coords}))).status,201);assert.equal(f.audit[0].action,'ATTENDANCE_GEOFENCE_CREATED');assert.equal(f.count(),1);
 const s=read('app/api/organization/attendance-locations/route.ts');assert.doesNotMatch(s,/attendanceRecord\.|attendanceEvent\.|employeeAssignment\.|organizationUnit\./);
});
test('shell destinations and direct routes require corresponding permissions; HR list reads metadata only',()=>{
 const shell=read('components/layout/erp-shell.tsx');assert.match(shell,/href: "\/attendance\/mobile".*permission: "attendance\.attendance\.create"/);assert.match(shell,/href: "\/hr\/personnel\/biometrics".*requiredGlobalPermissions: \["hr\.personnel\.view", "hr\.personnel\.update"\]/);assert.match(shell,/href: "\/organization\/attendance-locations".*requiredGlobalPermissions: \["organization\.locations\.manage"\]/);
 const hr=read('app/(erp)/hr/personnel/biometrics/page.tsx');assert.match(hr,/g\.scopes\.includes\("ALL"\)/);assert.doesNotMatch(hr,/referenceImageEncrypted|referenceImageIv|referenceImageAuthTag/);assert.match(hr,/#biometrics/);assert.match(read('app/(erp)/hr/personnel/[employeeId]/page.tsx'),/id="biometrics"/);
 for(const p of ['mobile','local-mobile']) {const s=read(`app/(erp)/attendance/${p}/page.tsx`);assert.match(s,/attendance\.attendance\.create/);assert.match(s,/if \(!punch\.allowed && !diagnosticsEnabled\) redirect/);assert.match(s,/assignment\?\.location \?\? assignment\?\.organizationUnit\.location/);}
 assert.match(read('components/attendance/local-mobile-attendance.tsx'),/disabled=\{busy \|\| !ready\}/);assert.match(read('services/face-local/main.py'),/def liveness_check[\s\S]*?return False/);
});
