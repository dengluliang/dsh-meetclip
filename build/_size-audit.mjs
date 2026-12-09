import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const r = await build({
  entryPoints: [path.join(root,'client-src/index.jsx')],
  absWorkingDir: root, nodePaths:[path.join(root,'build','node_modules')],
  bundle:true, write:false, metafile:true, format:'cjs', platform:'browser', target:'es2020',
  external:['react'], loader:{'.css':'text'}, jsxFactory:'React.createElement', jsxFragment:'React.Fragment',
  inject:[path.join(root,'client-src','react-shim.js')], define:{'process.env.NODE_ENV':'"production"'},
  minify:true, logLevel:'error'
})
const outs = r.metafile.outputs
const key = Object.keys(outs).find(k=>k.endsWith('index.jsx')) || Object.keys(outs)[0]
const rows = Object.entries(outs[key].inputs).map(([f,v])=>({f, b:v.bytesInOutput})).sort((a,b)=>b.b-a.b)
let total=0; for(const x of rows) total+=x.b
console.log('TOTAL', (total/1024).toFixed(1)+' KiB')
for (const x of rows) console.log((x.b/1024).toFixed(1).padStart(8)+' KiB  '+x.f.replace(root+'/',''))
