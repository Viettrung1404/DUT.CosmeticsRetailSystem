// Run from workspace root. No review or customer tables.
const {createRequire} = require('node:module');
const path=require('node:path'), fs=require('node:fs');
const back=path.resolve(__dirname,'../../backend');
const use=createRequire(path.join(back,'package.json'));
use('dotenv').config({path:path.join(back,'.env'),quiet:true});
const db=new (use('@prisma/client').PrismaClient)();
db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  const cats=await tx.category.findMany({select:{id:true,name:true,parentId:true}});
  const brands=await tx.brand.findMany({select:{id:true,name:true}});
  const products=await tx.product.findMany({select:{categoryId:true,brandId:true,isActive:true}});
  function stats(rows){
    return {total:rows.length,active:rows.filter(x=>x.isActive).length,brands:new Set(rows.map(x=>x.brandId).filter(Boolean)).size}
  }
  const tree=cats.map(c=>{
    const names=[c.name];
    for(let p=c.parentId;p;){
      const parent=cats.find(x=>x.id===p);
      if(!parent||names.length>cats.length)throw Error('Invalid category tree');
      names.unshift(parent.name);p=parent.parentId;
    }
    return {category:names.join(' / '),...stats(products.filter(x=>x.categoryId===c.id))};
  }).sort((a,b)=>a.category.localeCompare(b.category,'vi'));
  return {at:new Date(),...stats(products),categories:tree,byBrand:brands.map(b=>({name:b.name,count:products.filter(x=>x.brandId===b.id).length})).sort((a,b)=>b.count-a.count)};
},{timeout:30000}).then(out=>{
 fs.writeFileSync(path.resolve(__dirname,'../../docs/beautybert/data-audit/catalog.json'),JSON.stringify(out,null,2));
 console.log(out.total,out.active,out.brands,out.categories.length,out.byBrand.length);
 console.log(out.categories.filter(x=>x.total).map(x=>x.category+' '+x.total).join('\n'));
}).catch(e=>{console.error(e.code||e.name);process.exitCode=1}).finally(()=>db.$disconnect());
