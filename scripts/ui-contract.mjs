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
const car={id:'00000000-0000-4000-8000-000000000001',user_id:uid,name:'Mercedes · Sample',make:'Mercedes-Benz',model:'C180',year:1996,engine_code:'M111.920',option_codes:['580'],is_active:true,fin_fuel_from:'2026-12-03'}
const polo={id:'00000000-0000-4000-8000-000000000002',user_id:uid,name:'Polo · Sample',make:'Volkswagen',model:'Polo',year:2004,engine_code:'BBY',is_active:true}
const fixtureProc=(id,vehicle,title,tools,text)=>({id, vehicle_id:vehicle.id, title,tools,status:'draft',sources:[],system:'Sample',procedure_parts:[],procedure_steps:text.map((t,i)=>({id:id+'-s'+i,step_no:i+1,text:t,phase:'Test'})),procedure_runs:[]})
const fixtureRun=(id,proc,status='planned',done=false)=>({
 id,vehicle_id:proc.vehicle_id,procedure_id:proc.id,procedures:proc,status,
 procedure_run_steps:proc.procedure_steps.map(s=>({step_no:s.step_no,step_text_snapshot:s.text,phase_snapshot:s.phase,done_at:done?'2026-12-16T01:00:00Z':null,skipped:false})),
})
const scan=fixtureProc('scan-proc',car,'Sample diagnostic plan',['ThinkDiag'],['Record OBD live data.'])
const idle=fixtureProc('idle-proc',car,'Sample warm-idle readings',['OBD-II scanner'],['Prepare a report.','Record OBD live data.'])
const other=fixtureProc('polo-proc',polo,'Sample Polo scan',['OBD scanner'],['Record OBD live data.'])
const brakes=fixtureProc('brake-proc',car,'Sample left pad plan',[],['Remove the front left wheel.','Record the pad condition.'])
const hose=fixtureProc('hose-proc',car,'Sample left hose plan',[],['Prepare the job card.','Remove the left front wheel.'])
const finished=fixtureProc('finished-proc',car,'Sample finished scan',['OBD scanner'],['Record OBD live data.'])
const canned={
 vehicles:[car,polo],
 maintenance_schedules:[{id:'sched-1',vehicle_id:car.id,item:'Spark Plugs',priority:3,is_active:true,parts_needed:'Original long notes kept in the details. '.repeat(14),torque_spec:'Representative value',distance_interval_km:30000,time_interval_months:24,last_done_date:'2026-10-10',next_due_odometer:303145}],
 fuel_prices:[{effective_from:'2026-11-15',price_per_litre_kes:226.96,region:'Nairobi',grade:'super'},{effective_from:'2026-12-15',price_per_litre_kes:223.96,region:'Nairobi',grade:'super'}],
 fuel_photos:[{id:'photo-1',vehicle_id:car.id,storage_path:'sample/photo-1.jpg',taken_at:'2026-12-14T07:30:00Z',time_source:'exif',odometer_km:294560,read_status:'read',status:'waiting_payment',status_note:'No Fin fuel payment within 5 minutes yet',fuel_log_id:null},{id:'photo-2',vehicle_id:car.id,storage_path:'sample/photo-2.jpg',taken_at:'2026-12-10T12:51:00Z',time_source:'file',odometer_km:null,read_status:'unreadable',read_note:'low: glare over the digits',status:'check',status_note:'Odometer could not be read; type it in',fuel_log_id:null}],
 fin_fuel_payments:[{transaction_id:'fin-tx-2',vehicle_id:car.id,occurred_at:'2026-12-10T12:53:00Z',paid_on:'2026-12-10',amount_kes:2000,payee:'Sample Station B',mpesa_ref:'SAMPLE0002'},{transaction_id:'fin-tx-1',vehicle_id:car.id,occurred_at:'2026-12-08T13:12:00Z',paid_on:'2026-12-08',amount_kes:2000,payee:'Sample Station A',mpesa_ref:'SAMPLE0001'},{transaction_id:'fin-tx-9',vehicle_id:car.id,occurred_at:'2026-12-09T10:00:00Z',paid_on:'2026-12-09',amount_kes:9130,payee:'Sample Shop',mpesa_ref:'SAMPLE0009',not_fuel:true},{transaction_id:'fin-tx-0',vehicle_id:car.id,occurred_at:'2026-07-03T13:03:00Z',paid_on:'2026-07-03',amount_kes:7532,payee:'Sample Station C',mpesa_ref:'SAMPLE0000'}],
 fuel_logs:[{id:'fuel-1',vehicle_id:car.id,odometer_km:294152,logged_at:'2026-12-02',fuel_grade:'Petrol',volume_litres:30,total_cost_kes:6000,price_per_litre_kes:200,is_partial:false}],
 service_logs:[{id:'service-1',vehicle_id:car.id,service_type:'Oil and filter',performed_at:'2026-09-13',odometer_km:288410,total_cost_kes:3100}],
 work_orders:[{id:'work-1',vehicle_id:car.id,title:'Sample front brake inspection',opened_at:'2026-12-11',status:'Open',work_order_parts:[],work_order_schedule_items:[]}],
 snags:[{id:'snag-1',vehicle_id:car.id,title:'Sample washer spray check',reported_at:'2026-12-11',status:'Open',severity:'Low'}],
 parts:[{id:'part-1',vehicle_id:car.id,part_name:'Oil filter',part_number:'EXAMPLE-1',status:'In Stock',purchased_at:'2026-12-05',quantity:1,total_cost:2400}],
 procedure_runs:[fixtureRun('scan-run',scan,'in_progress'),fixtureRun('idle-run',idle),fixtureRun('polo-run',other),fixtureRun('left-pad-run',brakes,'in_progress'),fixtureRun('left-hose-run',hose),fixtureRun('finished-run',finished,'done',true)],
 procedures:[scan,idle,other,brakes,hose,finished,{id:'proc-1',vehicle_id:car.id,job_key:'wis-ap0020p0014a',title:'00.20 Maintenance service every 30 000 km/2 years',status:'draft',summary:'Sample manufacturer procedure',procedure_steps:[],procedure_runs:[]}],
 parts_store_catalogues:[{user_id:uid,revision:1,stock:{boxes:[{id:'box-001',code:'BOX-001',name:'Engine spares',shelf:'Garage shelf A'}],parts:[{id:'boxpart-1',box:'box-001',name:'Throttle body',quantity:1,donor:'Mercedes C180',condition:'Used'}],history:[],next:2}}],
}
const allRoutes=['/parts','/parts-store','/parts-store/box-001','/maintenance','/','/backup','/analysis','/dtc','/fuel','/procedures','/routes','/snags','/work-orders']
const theme=process.env.UI_THEME==='light'?'light':'dark'
const routes=theme==='light'?allRoutes.slice(0,4):allRoutes
const viewports=[{width:1440,height:900},{width:1024,height:768},{width:390,height:844}]
const metrics=[]
const isAudit=process.env.UI_AUDIT_ONLY==='1'
const checkSetup=theme==='dark'&&!isAudit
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
      const isRpc=req.method()==='POST'&&url.pathname.startsWith('/rest/v1/rpc/')
      if(!isRpc&&req.method()!=='GET'&&req.method()!=='HEAD') return route.fulfill({status:409,json:{message:'Read-only design fixture'}})
      if(url.pathname==='/auth/v1/user') return route.fulfill({json:user})
      const table=url.pathname.split('/').at(-1)
      const rows=(canned[table]||[]).filter(row=>[...url.searchParams].every(([key, cond])=>{
        if (cond.startsWith('eq.') && ['id','vehicle_id','is_active'].includes(key)) return String(row[key])===cond.slice(3)
        if (cond.startsWith('in.(') && ['vehicle_id','status'].includes(key)) return cond.slice(4,-1).split(',').includes(row[key])
        return true
      }))
      const single=(req.headers().accept||'').includes('application/vnd.pgrst.object+json')
      return route.fulfill({headers:{'access-control-allow-origin':'*','content-range':`0-${Math.max(0,rows.length-1)}/${rows.length}`},json:single?(rows[0]||null):rows})
    })
    await context.addInitScript(({session,vehicle,poloId,theme})=>{
      localStorage.setItem('sp-theme',theme)
      localStorage.setItem('sb-stallion-fixture-auth-token',JSON.stringify(session))
      localStorage.setItem('stallion_active_vehicle',new URLSearchParams(location.search).has('fixture-polo') ? poloId : vehicle)
    },{session,vehicle:car.id,poloId:polo.id,theme})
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
    if (checkSetup) {
      const reads = []
      const writes = []
      page.on('request',r=>{
        const url=new URL(r.url())
        if (url.origin!==db) return
        if (r.method()!=='GET' && r.method()!=='HEAD') writes.push(r.method()+' '+url.pathname)
        if (url.pathname.endsWith('/procedure_runs') && url.searchParams.has('status')) reads.push(url.searchParams)
      })
      await page.goto(base+'/procedures/run/scan-run',{waitUntil:'domcontentloaded'})
      const card=page.getByRole('region',{name:'While you’re at it',exact:true})
      const open=title=>card.getByRole('button',{name:'Open '+title,exact:true})
      const press=async locator=>{ if (viewport.width<600) await locator.tap(); else await locator.click() }
      await open('Sample warm-idle readings').waitFor()
      assert.equal(await open('Sample Polo scan').count(),0)
      assert.equal(await open('Sample finished scan').count(),0)
      assert.ok(reads.some(p=>p.get('vehicle_id')==='in.('+car.id+')'&&p.get('status')==='in.(planned,in_progress)'))
      assert.equal(await card.evaluate(el=>el.scrollWidth-el.clientWidth),0)
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
      if(viewport.width<=1100) assert.ok(await open('Sample warm-idle readings').evaluate(el=>el.getBoundingClientRect().height>=44))
      await page.screenshot({path:path.join(output,`${viewport.width}-setup-scan.png`),animations:'disabled'})
      await press(open('Sample warm-idle readings'))
      await page.waitForURL('**/procedures/run/idle-run')
      await page.locator('#step-2.is-ref-focus').waitFor()
      assert.match(await page.locator('.page-header h2').innerText(),/warm-idle/i)
      await press(page.getByRole('button',{name:'← Back to Sample diagnostic plan',exact:true}))
      await open('Sample warm-idle readings').waitFor()
      await press(card.getByRole('button',{name:'Scanner out',exact:true}))
      await open('Sample Polo scan').waitFor()
      assert.ok(reads.some(p=>p.get('vehicle_id')==='in.('+car.id+','+polo.id+')'))
      await press(open('Sample Polo scan'))
      await page.waitForURL('**/procedures/run/polo-run')
      await page.locator('#step-1.is-ref-focus').waitFor()
      assert.match(await page.locator('.page-header .page-sub').innerText(),/Polo/i)
      await page.goto(base+'/procedures/run/left-pad-run',{waitUntil:'domcontentloaded'})
      await open('Sample left hose plan').waitFor()
      assert.match(await card.innerText(),/Front-left wheel off/i)
      assert.equal(await open('Sample Polo scan').count(),0)
      await page.screenshot({path:path.join(output,`${viewport.width}-setup-wheel.png`),animations:'disabled'})
      await press(open('Sample left hose plan'))
      await page.locator('#step-2.is-ref-focus').waitFor()
      await page.goto(base+'/procedures',{waitUntil:'domcontentloaded'})
      await page.getByRole('searchbox').fill('Sample diagnostic plan')
      await press(page.getByRole('button',{name:'Sample diagnostic plan',exact:true}))
      await open('Sample warm-idle readings').waitFor()
      assert.equal(await open('Sample diagnostic plan').count(),0,'Do not suggest a run for the procedure already open')
      await page.screenshot({path:path.join(output,`${viewport.width}-setup-procedure.png`),animations:'disabled'})
      assert.equal(writes.length,0,'Suggestions and navigation must be read-only')
      console.log(`Shared setup: ${viewport.width}×${viewport.height}, scanner, both cars, access, exact steps, Back, no writes`)
      await page.goto(base+'/maintenance?fixture-polo=1',{waitUntil:'domcontentloaded'})
      const programme=page.locator('details.maintenance-source-fold')
      await programme.locator('summary').first().click()
      const fixed=programme.getByRole('checkbox',{name:/Use fixed-service intervals/})
      const oil=programme.getByRole('checkbox',{name:'Select Engine oil and filter — replace to track'})
      const plug=programme.getByRole('checkbox',{name:'Select Spark plugs — replace to track'})
      await fixed.waitFor()
      assert.equal(await oil.count(),0)
      await plug.waitFor()
      await press(fixed)
      await oil.waitFor()
      const timing=programme.locator('tr').filter({has:page.locator('summary',{hasText:'Timing belts — inspect'})})
      assert.match(await timing.innerText(),/First at 90,000 km; every 30,000 km thereafter/)
      assert.match(await timing.innerText(),/Reference only/)
      assert.equal(await timing.getByRole('checkbox').count(),0)
      const wipers=programme.locator('summary',{hasText:'Wipers and washers — check'})
      await press(wipers)
      await programme.getByText(/spray aim/).waitFor()
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
      if (viewport.width<600) assert.equal(await programme.locator('.table-wrapper').evaluate(el=>el.scrollWidth-el.clientWidth),0,'Polo dates and tracking must fit phone width')
      assert.equal(writes.length,0,'Viewing or selecting the basis must not write')
      await page.screenshot({path:path.join(output,`${viewport.width}-polo-programme.png`),animations:'disabled'})
      console.log(`Polo maintenance: ${viewport.width}×${viewport.height}, VW sources, fixed-service guard, reference-only timing belt, no writes`)

    }
    await context.close()
  }
  console.log(`${routes.length} routes × ${viewports.length} sizes; screenshots and computed styles in ${output}.`)
} finally {
  await fs.writeFile(path.join(output,'metrics.json'),JSON.stringify(metrics,null,2))
  await browser.close()
  await new Promise(resolve=>server.close(resolve))
}
