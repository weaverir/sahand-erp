const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function harness({denied=false,cross=false}={}){
 const calls=[],cache=new Map();const mocks={
  '@/libs/api-response':{successResponse:data=>Response.json({success:true,data}),errorResponse:(error,status)=>Response.json({success:false,error},{status})},
  '@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{calls.push('origin');if(cross)throw Error('origin');},authorizeGlobalRequest:async(r,p)=>{calls.push('permission');assert.equal(p,'warehouse.packing.confirm');if(denied)throw Error('denied');return {user:{id:'authenticated'}};}},
  '@/modules/auth/api-error-response':{authExceptionResponse:()=>Response.json({success:false},{status:403})},
  '@/modules/warehouse/packing-manifest-service':{confirmPackingManifest:async(actor,raw)=>{calls.push('service');assert.equal(actor,'authenticated');return {id:raw.manifestId};}}
 };
 function load(filename){const file=path.resolve(root,filename);if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);const result=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.deepEqual(result.diagnostics.filter(x=>x.category===1),[]);new Function('require','module','exports',result.outputText)(name=>{if(Object.hasOwn(mocks,name))return mocks[name];const f=name.startsWith('@/')?path.join(root,name.slice(2)):path.resolve(path.dirname(file),name);return load(f.endsWith('.ts')?f:f+'.ts');},m,m.exports);return m.exports;}
 return {route:load('app/api/warehouse/packing-confirmation/route.ts'),calls};
}
const request=(body,contentType='application/json')=>new Request('https://erp.test/api/warehouse/packing-confirmation',{method:'POST',headers:{'content-type':contentType},body});
test('confirmation HTTP POST authenticates server actor and returns private result',async()=>{const h=harness(),v=await h.route.POST(request(JSON.stringify({manifestId:'m'})));assert.equal(v.status,200);assert.equal(v.headers.get('Cache-Control'),'private, no-store');assert.deepEqual(await v.json(),{success:true,data:{id:'m'}});assert.deepEqual(h.calls,['origin','permission','service']);});
for(const [opts,expected] of [[{cross:true},['origin']],[{denied:true},['origin','permission']]])test('confirmation HTTP denied before body '+JSON.stringify(opts),async()=>{const h=harness(opts),v=await h.route.POST(request('not json'));assert.equal(v.status,403);assert.deepEqual(h.calls,expected);assert.equal(v.headers.get('Cache-Control'),'private, no-store');});
for(const [body,contentType,status] of [['{','application/json',400],['x'.repeat(8193),'application/json',413],['{}','text/plain',415]])test('confirmation HTTP rejects invalid body '+status,async()=>{const h=harness(),v=await h.route.POST(request(body,contentType));assert.equal(v.status,status);assert.deepEqual(h.calls,['origin','permission']);});
