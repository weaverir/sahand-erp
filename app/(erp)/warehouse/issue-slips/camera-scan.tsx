'use client';
import {useEffect,useRef,useState} from 'react';
type Detector={detect(source:HTMLVideoElement):Promise<{rawValue:string}[]>};
type DetectorConstructor=new(options:{formats:string[]})=>Detector;
export default function CameraScan({onScan,disabled}:{onScan:(code:string)=>void;disabled:boolean}){
 const video=useRef<HTMLVideoElement>(null);const callback=useRef(onScan);const [active,setActive]=useState(false);const [error,setError]=useState('');
 useEffect(()=>{callback.current=onScan;},[onScan]);
 useEffect(()=>{if(!active)return;let closed=false;let stream:MediaStream|null=null;let timer:ReturnType<typeof setTimeout>|undefined;const el=video.current;
 const stop=()=>{closed=true;if(timer!==undefined)clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());if(el)el.srcObject=null;};
 const start=async()=>{try{const Detector=(window as unknown as {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;if(!Detector||!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('اسکن دوربین در این مرورگر در دسترس نیست؛ از اسکنر یا ورود متن QR استفاده کنید.');const detector=new Detector({formats:['qr_code']});const opened=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(closed){opened.getTracks().forEach(track=>track.stop());return;}stream=opened;if(!el)throw new Error('نمای دوربین آماده نیست.');el.srcObject=opened;await el.play();
 const tick=async()=>{if(closed)return;try{const result=el.readyState>=2?await detector.detect(el):[];if(closed)return;if(result.length===1&&result[0].rawValue){const code=result[0].rawValue;stop();setActive(false);callback.current(code);return;}timer=setTimeout(()=>void tick(),250);}catch{if(!closed){stop();setError('خواندن QR ناموفق بود؛ از روش جایگزین استفاده کنید.');setActive(false);}}};void tick();
 }catch(e){if(!closed){stop();setError(e instanceof Error?e.message:'دسترسی به دوربین ناموفق بود.');setActive(false);}}};void start();return stop;
 },[active]);
 return <div className="space-y-2"><button type="button" disabled={disabled&&!active} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50" onClick={()=>{setError('');setActive(!active);}}>{active?'بستن دوربین':'اسکن با دوربین داخل سایت'}</button>{active&&<video ref={video} muted playsInline className="max-h-64 w-full rounded-lg bg-black"/>}{error&&<p role="alert" className="text-sm text-red-600">{error}</p>}<p className="text-xs opacity-70">دوربین به مرورگر دارای QR detector و HTTPS معتبر نیاز دارد؛ اسکنر و ورود دستی همیشه روش جایگزین هستند.</p></div>;
}
