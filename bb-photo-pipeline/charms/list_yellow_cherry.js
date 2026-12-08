// Lists CHM-006 Yellow Cherry as a Draft product (single colour). Stock Item is only linked (backup saved first).
const {api,B,T}=require('../clutches/listing/at'),fs=require('fs'),path=require('path'),sharp=require('../node_modules/sharp');
const P='tbleE0hPVfKi0xVLA',V='tblnUje4pZyI53p2C',S='tblf5wvSkmTGxB7Jr',IMG='fldiAnpnXe2Xc6CV1';
const DIR='/Users/nericakuguru/Documents/Beyond Beauty Assets/Visual Content/Photographs/Processed/Bag Charms/CHM-006/';
const STOCK='rec2RyOSKv7LvhnDM';
// gallery order: user's hero first (model 0213), then the other model shot, then the two product shots
const images=['CHM-006_06_6N8A0213_model.jpg','CHM-006_05_6N8A0212_model.jpg','CHM-006-STD_01_DSC00298.jpg','CHM-006-STD_02_DSC00302.jpg'];
const desc=`Two plump, ruffled yellow cherries hang from slim green stems under a stitched, deep green leaf, finished with a gold-tone spring ring. A bright, playful touch for totes, handbags and backpacks.

The spring ring clips straight onto a handle, strap or zip pull, no tools needed, so it moves easily from one bag to the next.

DETAILS:
- Two ruffled yellow cherries with a stitched leaf
- Gold-tone spring ring clasp
- Clips onto bag handles and straps`;
(async()=>{
 const before=await api(B+'/'+S+'/'+STOCK);
 fs.writeFileSync('exports/chm-006-stock-before-2026-12-09.json',JSON.stringify(before,null,1));
 const r=await api(B+'/'+P,{method:'POST',body:JSON.stringify({typecast:true,fields:{'Product Name':'Yellow Cherry Bag Charm','Product Description':desc,'Materials':before.fields.Material,'Status':'Draft','Style Code':'CHM-006','SKU (Product)':'CHM-006','Product Category':'Accessories','Category (Link)':['recPaJBie31v5nkRa'],'Sub-Category (Link)':['recLVhhgQvusfCH5W'],'Secondary Sub-Category (Link)':['recubjRi2VmdWpfIg']}})});
 const pid=r.id;console.log('product',pid);
 for(const f of images){
  const buf=await sharp(DIR+f).rotate().resize(1200,1600,{fit:'cover',position:'centre'}).jpeg({quality:90}).toBuffer();
  const x=await fetch('https://content.airtable.com/v0/'+B+'/'+pid+'/'+IMG+'/uploadAttachment',{method:'POST',headers:{Authorization:'Bearer '+T,'Content-Type':'application/json'},body:JSON.stringify({contentType:'image/jpeg',filename:f,file:buf.toString('base64')})});
  if(!x.ok)throw new Error(await x.text());console.log('uploaded',f,Math.round(buf.length/1024)+'KB')}
 const v=await api(B+'/'+V,{method:'POST',body:JSON.stringify({fields:{'SKU (old)':'CHM-006-STD',Products:[pid],'Stock Items':[STOCK],Active:true}})});
 await api(B+'/'+S+'/'+STOCK,{method:'PATCH',body:JSON.stringify({fields:{'Product (website)':[pid],'List on website':true}})});
 fs.writeFileSync('exports/chm-006-listing-2026-12-09.json',JSON.stringify({product:pid,variant:v.id},null,1));
 const f=(await api(B+'/'+P+'/'+pid)).fields;
 console.log(f['Product Name'],f.Status,'price',f['Price (KES)'],'stock',f['Total Stock Quantity'],'variants',f.Variants);console.log(f['Primary Image URL'].map(a=>a.filename+' '+a.width+'x'+a.height));
})().catch(e=>{console.log('STOP',String(e.message).slice(0,600));process.exit(1)});
