import { blankCoaDetails, coaDescriptionKey, newCoaDraft, type CoaDraft, type CoaParameter, type CoaProductDetails } from "./coa-domain";
import layout from "./coa-layout.json";

export type CoaPdfText = { text: string; x: number; y: number; width: number; height: number };
export type CoaImport = { description: string; productDetails: CoaProductDetails; parameters: CoaParameter[]; warnings: string[] };
const clean = (text: string) => text.replace(/\s+/gu, " ").trim();
const join = (items: CoaPdfText[]) => clean(items.sort((a,b) => Math.abs(a.y-b.y)>2 ? a.y-b.y : a.x-b.x).map(item=>item.text).join(" "));

/** Text is treated only as field data. PDF scripts, links and embedded files are never executed. */
export function extractCoaProduct(items: CoaPdfText[], width: number, height: number): CoaImport {
  if (!items.some(item=>item.text.trim())) throw new Error("This PDF has no readable text. Upload the original digital COA PDF rather than a scanned image, or enter the details manually.");
  const text = items.filter(item=>item.text.trim()).map(item=>({...item,x:item.x*612/width,y:item.y*792/height,width:item.width*612/width,height:item.height*792/height}));
  const at = (x1:number,y1:number,x2:number,y2:number) => join(text.filter(item=>item.x>=x1 && item.x<x2 && item.y>=y1 && item.y<y2));
  const premier = text.some(item=>/^item\s+description\s*:?$/i.test(item.text.trim()) && Math.abs(item.y-layout.fields.description[1])<4)
    && text.some(item=>/^specifications?$/i.test(item.text.trim()) && item.y>322 && item.y<342);
  const productDetails = blankCoaDetails();
  let description = "";
  const parameters: CoaParameter[] = [];
  if (premier) {
    const field = (key: keyof typeof layout.fields) => {const [x,y,w]=layout.fields[key];return at(x-1,y-3,x+w,y+3);};
    description=field("description");
    for(const key of Object.keys(productDetails) as (keyof CoaProductDetails)[]) productDetails[key]=field(key);
    layout.rowEdges.slice(0,-1).forEach((top,index)=>{
      const bottom=layout.rowEdges[index+1];
      const name=at(38,top+1,286,bottom+0.2),specification=at(288,top+1,527,bottom+0.2);
      if(name || specification) parameters.push({name,specification,result:""});
    });
  } else {
    // Other digital COAs with labelled product fields and a numbered three-column table.
    const labelValue=(pattern:RegExp) => {
      const label=text.find(item=>pattern.test(item.text.trim()));
      if(!label)return "";
      const inline=label.text.indexOf(":");
      if(inline>=0 && label.text.slice(inline+1).trim())return clean(label.text.slice(inline+1));
      const right=text.filter(item=>Math.abs(item.y-label.y)<3 && item.x>=label.x+label.width-1).sort((a,b)=>a.x-b.x);
      return right[0] ? clean(right[0].text) : "";
    };
    description=labelValue(/^(?:item|product)\s+(?:description|name)\b/i);
    productDetails.skuNumber=labelValue(/^(?:sku(?:\s+(?:number|no\.?))?|product\s+code)\s*:/i);
    productDetails.packSize=labelValue(/^pack\s*size\b/i);
    productDetails.shelfLife=labelValue(/^shelf\s*life\b/i);
    productDetails.market=labelValue(/^market\b/i);
    const parameter=text.find(item=>/^(?:parameters?|tests?)$/i.test(item.text.trim()));
    const specification=text.find(item=>/^specifications?$/i.test(item.text.trim()) && parameter && Math.abs(item.y-parameter.y)<5);
    const result=text.find(item=>/^results?$/i.test(item.text.trim()) && parameter && Math.abs(item.y-parameter.y)<5);
    if(parameter && specification && result && parameter.x<specification.x && specification.x<result.x){
      const a=(parameter.x+parameter.width/2+specification.x+specification.width/2)/2;
      const b=(specification.x+specification.width/2+result.x+result.width/2)/2;
      const numbered=text.filter(item=>/^\d{1,2}[.)]?$/.test(item.text.trim()) && item.x<parameter.x && item.y>parameter.y+4).sort((a,b)=>a.y-b.y);
      for(let i=0;i<numbered.length;i++){
        if(parseInt(numbered[i].text,10)!==i+1)break;
        const top=numbered[i].y-2,bottom=numbered[i+1] ? numbered[i+1].y-2 : numbered[i].y+14;
        const name=at(parameter.x-2,top,a,bottom),spec=at(a,top,b,bottom);
        if(name||spec)parameters.push({name,specification:spec,result:""});
      }
    }
  }
  if(!parameters.length)throw new Error("The parameter and specification table could not be identified. Use a digital COA in the Premier template, or enter the parameters manually. Nothing was saved.");
  if(parameters.length>15)throw new Error("This COA has more than 15 parameters. The Premier download template supports 15; enter and review the required parameters manually.");
  const warnings:string[]=[];
  if(!description)warnings.push("Item description was not found. Enter it before saving.");
  const missing=Object.entries(productDetails).filter(([,value])=>!value).map(([key])=>({skuNumber:"SKU Number",packSize:"Pack Size",shelfLife:"Shelf Life",market:"Market"})[key]);
  if(missing.length)warnings.push(`Complete the missing product details: ${missing.join(", ")}.`);
  if(parameters.some(row=>!row.name||!row.specification))warnings.push("Some parameter names or specifications are missing. Review every row.");
  if(new Set(parameters.map(row=>coaDescriptionKey(row.name))).size!==parameters.length)warnings.push("Duplicate parameter names were detected. Review the rows before saving.");
  return {description,productDetails,parameters,warnings};
}

export function importedCoaDraft(extracted:CoaImport):CoaDraft {
  return {...newCoaDraft(),description:extracted.description,productDetails:structuredClone(extracted.productDetails),parameters:structuredClone(extracted.parameters).map(row=>({...row,result:""})),updateProductDefaults:true};
}

export async function readCoaUpload(file:File):Promise<CoaImport> {
  if(file.size>10*1024*1024)throw new Error("Choose a COA PDF smaller than 10 MB.");
  if(!/\.pdf$/i.test(file.name))throw new Error("Choose a PDF certificate of analysis.");
  const data=new Uint8Array(await file.arrayBuffer());
  if(new TextDecoder().decode(data.slice(0,5))!=="%PDF-")throw new Error("This file is not a valid PDF.");
  const pdfjs=await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc="/vendor/pdfjs-6.5.438/pdf.worker.min.mjs";
  const task=pdfjs.getDocument({data,stopAtErrors:true,disableFontFace:true,useSystemFonts:true});
  let rejectPassword:(error:Error)=>void=()=>{};
  const password=new Promise<never>((_,reject)=>{rejectPassword=reject;});
  task.onPassword=()=>rejectPassword(new Error("This PDF is password protected. Upload an unlocked COA PDF."));
  let timeout:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error("This PDF took too long to read. Try a smaller digital COA PDF.")),30000);});
  try{
    const pdf=await Promise.race([task.promise,password,deadline]);
    if(pdf.numPages!==1)throw new Error("Upload one single-page COA at a time so different products are not combined.");
    const page=await pdf.getPage(1),viewport=page.getViewport({scale:1}),content=await page.getTextContent();
    const items:CoaPdfText[]=content.items.flatMap(item=>{
      if(!("str" in item))return [];
      const transform=pdfjs.Util.transform(viewport.transform,item.transform);
      return [{text:item.str,x:transform[4],y:transform[5],width:item.width,height:item.height}];
    });
    return extractCoaProduct(items,viewport.width,viewport.height);
  }catch(error){
    if(error instanceof Error && /password|worker was destroyed/i.test(error.message))throw new Error("This PDF is password protected. Upload an unlocked COA PDF.");
    throw error;
  }finally{clearTimeout(timeout);await task.destroy();}
}
