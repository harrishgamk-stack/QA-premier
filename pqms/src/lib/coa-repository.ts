import { backendError,isLive,supabase } from "./repository";
import type { CoaCertificate } from "./coa-domain";
import { createCoaPdf } from "./coa-pdf";
export async function coaRequest<T>(action:string,parameters:Record<string,string>={},body?:unknown):Promise<T> {
  if(!isLive) throw new Error("Certificates of Analysis are available in the live company workspace.");
  const query=new URLSearchParams({module:"coa",action,...parameters});
  const {data,error}=await supabase().functions.invoke(`pqms?${query}`,{method:body===undefined?"GET":"POST",...(body===undefined?{}:{body:body as object})});
  if(error) throw new Error(await backendError(error));if(data?.error)throw new Error(data.error);return data;
}
let template:Promise<ArrayBuffer> | undefined;
export async function coaPdfBytes(certificate:CoaCertificate) {
  template ??= fetch("/templates/premier-coa-blank.pdf").then(response=>{if(!response.ok)throw new Error("The original COA template is unavailable.");return response.arrayBuffer();}).catch(error=>{template=undefined;throw error;});
  return createCoaPdf(certificate,await template);
}
export async function downloadCoa(certificate:CoaCertificate) {
  const bytes=await coaPdfBytes(certificate),url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"application/pdf"}));
  const link=document.createElement("a");link.href=url;link.download=`COA_${certificate.description}_${certificate.batch_details.batchNo}_${certificate.batch_details.dateIssued}.pdf`.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_");link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
