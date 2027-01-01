// Only load these local PDF.js resources for documents that need them.
const assets=import.meta.glob<string>('../node_modules/pdfjs-dist/{cmaps/*.bcmap,wasm/*.wasm}',{eager:true,query:'?url&inline',import:'default'})
export function resource(path:string){
  const encoded=assets['../node_modules/pdfjs-dist/'+path]
  if(!encoded?.startsWith('data:'))throw Error('PDF resource unavailable')
  return Uint8Array.from(atob(encoded.split(',')[1]),c=>c.charCodeAt(0))
}
