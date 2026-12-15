import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const pw = await import(process.env.UI_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const portable = process.env.UI_CHROMIUM_MODULE
  ? (await import(pathToFileURL(process.env.UI_CHROMIUM_MODULE).href)).default : null
const browser = await pw.chromium.launch(portable
  ? { executablePath: await portable.executablePath(), args: portable.args, headless: true }
  : { headless: true })
const root = path.resolve(process.env.UI_DIST || 'dist')
const output = process.env.UI_CAPTURE_DIR || 'artifacts/ui-contract'
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'}
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost')
    const rel = url.pathname.startsWith('/assets/') ? url.pathname.slice(1) : 'index.html'
    const target=path.resolve(root,rel)
    if(!target.startsWith(root+path.sep)) {res.writeHead(404).end();return}
    res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream'}).end(await fs.readFile(target))
  } catch { res.end() }
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const base='http://127.0.0.1:'+server.address().port
const db='https://stallion-fixture.invalid'
const uid='11111111-1111-4111-8111-111111111111'
const user={id:uid,email:'sample@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{}}
const session={access_token:'synthetic',refresh_token:'synthetic',expires_at:Math.floor(Date.now()/1000)+3600,user}
const car={id:'00000000-0000-4000-8000-000000000001',user_id:uid,name:'Mercedes · Sample',make:'Mercedes-Benz',model:'C180',year:1996,engine_code:'M111.920',option_codes:['580'],is_active:true}
const canned={
 vehicles:[car],
 maintenance_schedules:[{id:'sched-1',vehicle_id:car.id,item:'Spark Plugs',priority:3,is_active:true,parts_needed:'Original long notes kept in the details. '.repeat(14),torque_spec:'Representative value',distance_interval_km:30000,time_interval_months:24,last_done_date:'2026-10-10',next_due_odometer:303145}],
 fuel_logs:[{id:'fuel-1',vehicle_id:car.id,odometer_km:294152,logged_at:'2026-12-02',fuel_grade:'Petrol',volume_litres:30,total_cost_kes:6000,price_per_litre_kes:200,is_partial:false}],
 service_logs:[{id:'service-1',vehicle_id:car.id,service_type:'Oil and filter',performed_at:'2026-09-13',odometer_km:288410,total_cost_kes:3100}],
 work_orders:[{id:'work-1',vehicle_id:car.id,title:'Sample front brake inspection',opened_at:'2026-12-11',status:'Open',work_order_parts:[],work_order_schedule_items:[]}],
 snags:[{id:'snag-1',vehicle_id:car.id,title:'Sample washer spray check',reported_at:'2026-12-11',status:'Open',severity:'Low'}],
 parts:[{id:'part-1',vehicle_id:car.id,part_name:'Oil filter',part_number:'EXAMPLE-1',status:'In Stock',purchased_at:'2026-12-05',quantity:1,total_cost:2400}],
 procedures:[{id:'proc-1',vehicle_id:car.id,job_key:'wis-ap0020p0014a',title:'00.20 Maintenance service every 30 000 km/2 years',status:'draft',summary:'Sample manufacturer procedure',procedure_steps:[],procedure_runs:[]}],
 parts_store_catalogues:[{user_id:uid,revision:1,stock:{boxes:[{id:'box-001',code:'BOX-001',name:'Engine spares',shelf:'Garage shelf A'}],parts:[{id:'boxpart-1',box:'box-001',name:'Throttle body',quantity:1,donor:'Mercedes C180',condition:'Used'}],history:[],next:2}}],
}
const allRoutes=['/parts','/parts-store','/parts-store/box-001','/maintenance','/','/backup','/analysis','/dtc','/fuel','/procedures','/routes','/snags','/work-orders']
const theme=process.env.UI_THEME==='light'?'light':'dark'
const routes=theme==='light'?allRoutes.slice(0,4):allRoutes
const viewports=[{width:1440,height:900},{width:1024,height:768},{width:390,height:844}]
const metrics=[]
const isAudit=process.env.UI_AUDIT_ONLY==='1'
const readCss=(locator)=>locator.evaluate(el=>{
 const s=getComputedStyle(el)
 return {fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,lineHeight:s.lineHeight,letterSpacing:s.letterSpacing,textTransform:s.textTransform,color:s.color}
})
async function css(locator) {
  // Router/vehicle load can briefly replace the placeholder heading.
  await locator.waitFor({state:'visible',timeout:8000})
  for(let i=0;i<25;i++){
    const style=await readCss(locator).catch(()=>null)
    if(style?.fontFamily) return style
    await new Promise(resolve=>setTimeout(resolve,40))
  }
  throw Error('Could not read computed style from the active screen')
}
const slug=route=>route.replace(/^\//,'').replaceAll('/','-')||'dashboard'
await fs.mkdir(output,{recursive:true})
try {
  for(const viewport of viewports) {
    const context=await browser.newContext({ viewport,hasTouch:viewport.width<600,isMobile:false })
    await context.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url())
      if(url.origin===base||url.hostname==='fonts.googleapis.com'||url.hostname==='fonts.gstatic.com') return route.continue()
      if(url.origin!==db) return route.abort()
      if(req.method()!=='GET'&&req.method()!=='HEAD') return route.fulfill({status:409,json:{message:'Read-only design fixture'}})
      if(url.pathname==='/auth/v1/user') return route.fulfill({json:user})
      const table=url.pathname.split('/').at(-1), rows=canned[table]||[]
      const single=(req.headers().accept||'').includes('application/vnd.pgrst.object+json')
      return route.fulfill({headers:{'access-control-allow-origin':'*','content-range':`0-${Math.max(0,rows.length-1)}/${rows.length}`},json:single?(rows[0]||null):rows})
    })
    await context.addInitScript(({session,vehicle,theme})=>{
      localStorage.setItem('sp-theme',theme)
      localStorage.setItem('sb-stallion-fixture-auth-token',JSON.stringify(session))
      localStorage.setItem('stallion_active_vehicle',vehicle)
    },{session,vehicle:car.id,theme})
    const page=await context.newPage()
    let reference
    for(const route of routes) {
      await page.goto(base+route,{waitUntil:'domcontentloaded'})
      await page.locator('.main-content .page').first().waitFor({timeout:8000})
      await page.locator(`html[data-theme="${theme}"]`).waitFor({state:'attached'})
      if(route==='/parts-store/box-001') await page.getByRole('heading',{name:'BOX-001',exact:true}).waitFor({timeout:8000})
      if(route==='/parts-store') await page.getByText('Engine spares',{exact:true}).waitFor({timeout:8000})
      const heading=page.locator('.main-content .page-header h2, .main-content .store-header h1, .main-content .dashboard-titlebar h2').first()
      const type=await heading.count()?await css(heading):null
      const span=await page.evaluate(()=>{const e=document.querySelector('.main-content');return {body:document.documentElement.scrollWidth-window.innerWidth,main:e?e.scrollWidth-e.clientWidth:0}})
      metrics.push({route,viewport,theme,type,overflow:span})
      await page.screenshot({path:path.join(output,`${viewport.width}-${slug(route)}.png`),animations:'disabled',timeout:12000})
      if(route==='/parts') {reference=type;assert.ok(reference?.fontFamily.includes('Barlow Condensed'),'Parts Log must use the shared display face')}
      if(route.startsWith('/parts-store')&&!isAudit){
        assert.deepEqual(type,reference,`${route}: page title must match Parts Log at ${viewport.width}px`)
        assert.equal(span.body,0,`${route}: page must not overflow viewport`)
        const label=page.locator('.store-page label').first()
        if(await label.count()) assert.equal((await css(label)).fontFamily,(await css(page.locator('body'))).fontFamily)
        if(route==='/parts-store/box-001') {
          await page.getByRole('button',{name:'QR label',exact:true}).click()
          await page.getByRole('img',{name:'QR label for BOX-001'}).waitFor()
          await page.screenshot({path:path.join(output,`${viewport.width}-box-qr.png`),animations:'disabled',timeout:12000})
          await page.getByRole('button',{name:'Take out',exact:true}).click()
          await page.getByLabel('Note (optional)').waitFor()
          await page.screenshot({path:path.join(output,`${viewport.width}-box-take-out.png`),animations:'disabled',timeout:12000})
        }
      }
      if(route==='/maintenance'&&!isAudit){
        const spark=page.locator('details.maintenance-task-card').filter({has:page.locator('summary',{hasText:/^Spark Plugs$/})}).last()
        await spark.waitFor()
        assert.equal(await spark.evaluate(el=>el.open),false)
        await spark.locator('summary').click()
        await spark.getByText('Representative value',{exact:true}).waitFor()
      }
    }
    await context.close()
  }
  console.log(`${routes.length} routes × ${viewports.length} sizes; screenshots and computed styles in ${output}.`)
} finally {
  await fs.writeFile(path.join(output,'metrics.json'),JSON.stringify(metrics,null,2))
  await browser.close()
  await new Promise(resolve=>server.close(resolve))
}
