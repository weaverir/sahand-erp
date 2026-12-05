import {validatePreventiveProfile,type PreventiveProfile} from './preventive-mrp-policy.ts';
export const PREVENTIVE_ENTITY='PreventiveMrpSettings';
export const PREVENTIVE_ID='material-location-v1';
export const PREVENTIVE_ACTION='PREVENTIVE_MRP_SETTINGS';
export const MAX_PREVENTIVE_PROFILES=60;
export type StoredPreventiveProfile=PreventiveProfile&{horizonDays:number};
export class PreventiveMrpError extends Error{constructor(message:string,public statusCode=400){super(message);}}
const invalid=():never=>{throw new PreventiveMrpError('تنظیمات تأمین پیشگیرانه نامعتبر است.');};
const ident=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function obj(v:unknown,keys:readonly string[]){if(!v||typeof v!=='object'||Array.isArray(v))return invalid();const r=v as Record<string,unknown>;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return invalid();return r;}
export function profileKey(itemId:string,locationId:string){return JSON.stringify([itemId,locationId]);}
export function parsePreventiveProfile(raw:unknown):StoredPreventiveProfile{
 const p=obj(raw,['itemId','locationId','unit','safetyStock','bufferDays','tiers','horizonDays']);
 if(!ident(p.itemId)||!ident(p.locationId)||typeof p.unit!=='string'||typeof p.safetyStock!=='string'||typeof p.bufferDays!=='number'||typeof p.horizonDays!=='number'||!Number.isInteger(p.horizonDays)||p.horizonDays<1||p.horizonDays>365||!Array.isArray(p.tiers)||p.tiers.length>30)return invalid();
 const tiers=p.tiers.map(t=>{const r=obj(t,['maxQuantity','leadDays']);if(typeof r.maxQuantity!=='string'||typeof r.leadDays!=='number')return invalid();return {maxQuantity:r.maxQuantity,leadDays:r.leadDays};});
 const profile={itemId:p.itemId,locationId:p.locationId,unit:p.unit,safetyStock:p.safetyStock,bufferDays:p.bufferDays,horizonDays:p.horizonDays,tiers};
 try{validatePreventiveProfile(profile);}catch{return invalid();}
 if(profile.horizonDays<Math.max(...tiers.map(t=>t.leadDays))+profile.bufferDays)return invalid();
 return profile;
}
export function parsePreventiveRegistry(raw:unknown):StoredPreventiveProfile[]{const r=obj(raw,['profiles']);if(!Array.isArray(r.profiles)||r.profiles.length>MAX_PREVENTIVE_PROFILES)return invalid();const profiles=r.profiles.map(parsePreventiveProfile);if(new Set(profiles.map(p=>profileKey(p.itemId,p.locationId))).size!==profiles.length)return invalid();return profiles;}
export type PreventiveCommand={action:'UPSERT';expectedRevision:string|null;profile:StoredPreventiveProfile}|{action:'REMOVE';expectedRevision:string|null;itemId:string;locationId:string};
export function parsePreventiveCommand(raw:unknown):PreventiveCommand{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();const a=raw as Record<string,unknown>;
 if(a.expectedRevision!==null&&!ident(a.expectedRevision))return invalid();
 if(a.action==='UPSERT'){const r=obj(a,['action','expectedRevision','profile']);return {action:'UPSERT',expectedRevision:a.expectedRevision as string|null,profile:parsePreventiveProfile(r.profile)};}
 if(a.action==='REMOVE'){const r=obj(a,['action','expectedRevision','itemId','locationId']);if(!ident(r.itemId)||!ident(r.locationId))return invalid();return {action:'REMOVE',expectedRevision:a.expectedRevision as string|null,itemId:r.itemId,locationId:r.locationId};}
 return invalid();
}
export function applyPreventiveCommand(profiles:StoredPreventiveProfile[],command:PreventiveCommand){
 const key=command.action==='UPSERT'?profileKey(command.profile.itemId,command.profile.locationId):profileKey(command.itemId,command.locationId);
 const next=profiles.filter(p=>profileKey(p.itemId,p.locationId)!==key);if(command.action==='UPSERT')next.push(command.profile);else if(next.length===profiles.length)throw new PreventiveMrpError('پروفایل یافت نشد.',404);
 return parsePreventiveRegistry({profiles:next}).sort((a,b)=>profileKey(a.itemId,a.locationId).localeCompare(profileKey(b.itemId,b.locationId)));
}
