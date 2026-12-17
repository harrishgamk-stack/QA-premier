"""Keep the supplied certificate's vector letterhead/grid; physically remove values."""
import argparse, json, sys
from datetime import datetime
from pathlib import Path
local_modules = Path.cwd() / 'tmp' / 'coa' / 'python'
if local_modules.exists(): sys.path.insert(0, str(local_modules))
import pymupdf as fitz

parser = argparse.ArgumentParser()
parser.add_argument('source')
args = parser.parse_args()
doc = fitz.open(args.source)
if len(doc) != 1 or tuple(doc[0].rect) != (0, 0, 612, 792): raise ValueError('Expected the one-page Letter certificate template')
page = doc[0]
horizontal = sorted(set(round(d['rect'].y0,2) for d in page.get_drawings() if 325 < d['rect'].y0 < 545 and d['rect'].width > 200 and d['rect'].height < 1))
if len(horizontal) != 17: raise ValueError(f'Expected header plus fifteen result rows: {horizontal}')
layout = {'width':612,'height':792,'rowEdges':horizontal[1:],'columns':[37.08,286.99,526.68,598.56], 'fontSize':9.96,
  'fields':{'manufacturingDate':[120.38,267.41,89], 'expiryDate':[120.38,279.05,89], 'skuNumber':[120.38,290.57,89], 'packSize':[120.38,302.09,89],
    'batchNo':[311.71,267.41,89], 'lotNo':[311.71,279.05,89], 'line':[311.71,290.57,89], 'shift':[311.71,302.09,89],
    'shelfLife':[502.78,267.41,95], 'market':[502.78,279.05,95], 'dateIssued':[502.78,290.57,95], 'status':[502.78,302.09,95], 'description':[120.38,313.37,477]}}
def clean_text(rect): return ' '.join(page.get_textbox(fitz.Rect(rect)).replace('\ufffd','°').split())
def field_text(key):
    x,baseline,width=layout['fields'][key]
    return clean_text([x-0.1,baseline-8.9,x+width,baseline+2.2])
fixture={'description':field_text('description'),'productDetails':{key:field_text(key) for key in ['skuNumber','packSize','shelfLife','market']},'batchDetails':{key:field_text(key) for key in ['manufacturingDate','expiryDate','batchNo','lotNo','line','shift','dateIssued','status']},'parameters':[]}
for key in ['manufacturingDate','expiryDate','dateIssued']:
    fixture['batchDetails'][key]=datetime.strptime(fixture['batchDetails'][key],'%d/%m/%Y').strftime('%Y-%m-%d')
for top,bottom in zip(layout['rowEdges'], layout['rowEdges'][1:]):
    name=clean_text([38,top+0.6,285.5,bottom-0.1]); specification=clean_text([288,top+0.6,525.5,bottom-0.1]); result=clean_text([528,top+0.6,598,bottom-0.1])
    if name: fixture['parameters'].append({'name':name,'specification':specification,'result':result})
Path('tmp/coa/source-fixture.json').write_text(json.dumps(fixture,ensure_ascii=False,indent=2),encoding='utf8')
for rectangle in [(119.9,258,210,304.4),(311.2,258,400.8,304.4),(502.2,258,599,304.4),(119.9,304.4,599,316.1),(38,340,285.5,543.5),(288,340,525.5,543.5),(527.5,340,598.3,543.5)]:
    page.add_redact_annot(fitz.Rect(rectangle),fill=False,cross_out=False)
page.apply_redactions(images=0,graphics=0,text=0)
doc.scrub(metadata=True,xml_metadata=True,hidden_text=True,redactions=False,remove_links=True)
for key in ['StructTreeRoot','MarkInfo','Metadata','PieceInfo']: doc.xref_set_key(doc.pdf_catalog(),key,'null')
doc.set_metadata({})
out=Path('public/templates/premier-coa-blank.pdf');out.parent.mkdir(parents=True,exist_ok=True)
doc.save(out,garbage=4,deflate=True,clean=True)
Path('src/lib/coa-layout.json').write_text(json.dumps(layout,indent=2),encoding='utf8')
blank=fitz.open(out); blank_text=blank[0].get_text()
source_values=[fixture['description'],*fixture['productDetails'].values(),*fixture['batchDetails'].values(),*[value for parameter in fixture['parameters'] for value in parameter.values()]]
for value in source_values:
    if len(value)>=6 and value in blank_text: raise ValueError('A source value remains in the blank template')
print(json.dumps({'templateBytes':out.stat().st_size,'rowEdges':layout['rowEdges'],'sourceParameterCount':len(fixture['parameters']),'blankContainsSourceValues':False}))
