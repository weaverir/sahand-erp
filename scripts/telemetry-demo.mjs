// Local simulator. Issue a demo credential in the ERP telemetry page first.
const token=process.env.DEMO_DEVICE_TOKEN;
const machineId=process.env.DEMO_MACHINE_ID??'demo_cut_smart';
if(!/^demo_[A-Za-z0-9_-]{3,70}$/.test(machineId)||!token||!(/^[a-f0-9]{64}$/).test(token))throw new Error('A valid demo machine id and demo device token are required.');
const port=process.env.DEMO_PORT??'3000';
if(!/^[0-9]{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)throw new Error('Invalid local port');
const url=`http://127.0.0.1:${port}/api/production/device-telemetry/ingest`;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const sample={machineId,sequence:1,observedAt:new Date().toISOString(),state:'RUNNING',counter:100};
async function send(body){const res=await fetch(url,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});console.log(`Sequence ${body.sequence}: HTTP ${res.status}`,await res.text());if(!res.ok)throw new Error('Ingest rejected; issue a fresh demo credential or inspect the server response.');}
await send(sample);await send(sample); // identical retry: no extra write
await wait(5500);await send({...sample,sequence:2,observedAt:new Date().toISOString(),state:'IDLE',counter:105});
console.log('Done. Stop for 90+ seconds to test STALE. Raw counter never posts stock.');
