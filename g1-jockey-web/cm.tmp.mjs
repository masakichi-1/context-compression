import { chromium } from 'playwright';
const out='/tmp/claude-0/-home-user/d1c8fa3d-abc7-5976-8cb3-d8cfef7e96e0/scratchpad/';
const b = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport:{width:1100,height:700} });
const lines=[]; p.on('console',()=>{});
await p.goto('http://localhost:4173/?q=low'); await p.waitForTimeout(800);
await p.getByText('レース', {exact:false}).first().click();
await p.getByTestId('setup-quality').selectOption('low');
await p.getByTestId('setup-start').click();
const seen=new Set();
for (let i=0;i<240;i++){ await p.waitForTimeout(500); const t=await p.getByTestId('commentary').textContent({timeout:200}).catch(()=>null); if(t&&!seen.has(t)){seen.add(t);lines.push(t); if(lines.length===2) await p.screenshot({path:out+'caption.png'});} if(await p.getByTestId('result-title').count().catch(()=>0)) break; }
console.log(lines.join('\n'));
await b.close();
