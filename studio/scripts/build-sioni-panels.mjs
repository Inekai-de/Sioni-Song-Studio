const {default:esbuild}=await import(process.env.ESBUILD_MODULE||"esbuild");
import {fileURLToPath} from "node:url";
import path from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
const shim=path.join(root,"frontend/sioni/core.ts");
const out="src-tauri/resources/panels";
const workers=[["transport-worklet","worklet"],["stem-decode-worker","decode"]];
for(const [source,name] of workers){await esbuild.build({absWorkingDir:root,entryPoints:["frontend/react/stems/"+source+".ts"],bundle:true,minify:true,target:"es2022",outfile:out+"/"+name+".js"});}
await esbuild.build({absWorkingDir:root,entryPoints:["frontend/sioni/panel.tsx"],charset:"utf8",bundle:true,minify:true,jsx:"automatic",target:"es2022",outfile:"src-tauri/resources/panels/panel.js",define:{"process.env.NODE_ENV":'"production"',"import.meta.env":JSON.stringify({DEV:false,MODE:"production",MUSIC_GENERATOR_BRANDING:""})},plugins:[{name:"studio-panel",setup(build){build.onResolve({filter:/\?worker/},args=>({path:args.path,namespace:"worker-path"}));build.onLoad({filter:/.*/,namespace:"worker-path"},args=>({contents:args.path.endsWith("&url")?'export default "/worklet.js";':'export default class extends Worker{constructor(){super("/decode.js",{type:"module"})}}'}));build.onResolve({filter:/^@tauri-apps\/(api\/(core|event|window|webviewWindow)|plugin-dialog|plugin-opener)$/},()=>({path:shim}));}}]});
