/* eslint-disable @typescript-eslint/no-require-imports */
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const cache=new Map();
function load(file){
 const full=path.resolve(__dirname,'..',file);
 if(cache.has(full))return cache.get(full);
 const m={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)(id=>id.startsWith('.')?load(path.resolve(path.dirname(full),id.endsWith('.ts')?id:id+'.ts')):require(id),m,m.exports);
 cache.set(full,m.exports);return m.exports;
}
module.exports=load('modules/production/production-holiday-schedule.ts');
