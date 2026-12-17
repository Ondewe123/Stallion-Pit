// Paraphrased work, not a replacement for VW’s workshop method. Refs use the
// printed pages in Volkswagen AG, Polo 2002 onward, Maintenance, ed. 02.2018.
const toc = 'https://dms.kfz-verlag.de/pub/more_downloads/en-ebook-vw-polo-9n-0010.pdf'
const source = 'https://www.scribd.com/document/524596394/matinanceSM-28-vw-polo'
const doc = (section, page) => ({id:null, href:source,title:'VW Polo Maintenance · 02.2018',code:`VW §${section} · p. ${page}`})
const draft = (item,category,km,months,worksheet,method,summary,extra={}) => ({
  item,category,km,months,reference:worksheet.code,source:{...worksheet},
  task:{summary:[summary],aliases:extra.aliases || []},method,
  ...extra,
})
const inspect=(item,category,page,summary,aliases=[])=>draft(item,category,30000,24,doc('2.6','16–18'),page&&doc('4',page),summary,{fixed:true,aliases})
const oil=(item,category,page,summary,aliases=[])=>draft(item,category,15000,12,doc('2.2.1 / 2.4','8, 13–14'),page&&doc('4',page),summary,{fixed:true,aliases})
const additions=[
  draft('Brake fluid change','Brakes',null,24,doc('2.8','24'),doc('4.7','42'),'Renew the fluid in the brake and clutch hydraulic circuits as applicable. This is separate from reservoir-level checks.',{aliases:['Brake Fluid','Brake Fluid Replacement','Replace Brake Fluid']}),
  draft('Cabin dust filter — replace','Cabin',30000,24,doc('2.2.3 / 2.8','10, 20, 24'),doc('4','108'),'Clean debris out of the housing and replace the cabin filter.',{aliases:['Cabin Filter','Cabin Air Filter','Pollen Filter']}),
  draft('Engine air filter — replace','Filters',60000,48,doc('2.2.3 / 2.8','10, 21, 24'),doc('4','71'),'Clean the airbox and fit a new engine air filter. Dusty operating conditions can justify earlier attention.',{aliases:['Air Filter','Air Filter Replacement','Engine Air Filter']}),
  draft('Spark plugs — replace','Engine',60000,48,doc('2.2.5 / 2.8','11, 21, 24'),doc('4.55.3','119'),'Renew the spark plugs using the BBY method and the applicable plug and tightening specification.',{aliases:['Spark Plugs','Spark Plug Replacement','Replace Spark Plugs']}),
  draft('Timing belts — inspect','Engine',null,null,doc('2.2.4 / 2.8','11, 22'),doc('4.54','112'),'VW lists a condition check for this BBY belt-drive branch, not a fixed replacement interval. Use the BBY method and verify history before deciding any preventive replacement.',{referenceOnly:true,intervalLabel:'First at 90,000 km; every 30,000 km thereafter',aliases:['Timing Belt Inspection']}),
]
const rules=[
  oil('Engine oil and filter — replace','Engine','75','Drain or extract the engine oil, fit a filter, and refill to the correct level using the VW approval applicable to this car.',['Engine Oil & Filter','Engine Oil and Filter']),
  oil('Front and rear brake friction material — measure','Brakes','59','Inspect and measure front pads and rear pads or linings, according to equipment. Record results; replacement is condition-based.',['Front and rear brake pad thickness']),
  oil('Service interval display — reset','Electrical','103','Reset the correct service indication once the actual service is finished. Do not change the vehicle’s service coding just to clear a display.'),
  oil('Next service label and service record — update','Records','26','Record what was actually completed and the correct next service date or distance. Set the label to the service that was performed.'),
  inspect('Battery — test','Electrical','42','Test the battery with suitable diagnostic equipment and record the result.'),
  inspect('Front lights and indicators — check','Electrical',null,'Operate side, dipped/main beam, indicator and hazard lamps. Include fitted front fog lamps.'),
  inspect('Rear and luggage-area lights — check','Electrical',null,'Check tail, brake, reverse, rear fog, plate, indicator and hazard lights, and the luggage-area lamp where fitted.'),
  inspect('Interior lights and warning lamps — check','Electrical',null,'Check interior and glovebox lights, warning lamps and the accessory socket where fitted.'),
  inspect('Horn — function check','Electrical',null,'Operate the horn and confirm it sounds.'),
  inspect('Vehicle diagnostic system — test','Electrical','63','Run the vehicle systems test, save the findings and investigate any faults separately.'),
  inspect('Wipers and washers — check','Visibility','90','Check wiper and washer operation, condition and spray aim. Include rear or headlamp equipment if fitted. This is not a teardown or bearing lubrication.',['Windshield wipers and washers','Wipers and washers']),
  inspect('Door check straps — lubricate','Body','108','Lubricate the door check mechanisms using the specified VW procedure. This is not a blanket hinge overhaul.',['Door arrester lubrication','Door check strap lubrication']),
  inspect('Tyre pressures including spare — check','Wheels','49','Check all four pressures and the spare, if fitted, against the correct figures for tyre size and loading.'),
  inspect('Road tyres — inspect and measure tread','Wheels','49','Record tyre type, condition, wear pattern and tread depth for each road wheel.'),
  inspect('Spare tyre — inspect and measure tread','Wheels','49','Inspect the fitted spare for damage and wear and record its tread. If there is no spare, check the fitted repair kit instead.'),
  inspect('Engine bay and engine underside — inspect','Engine','81','Look above and below for leaks or visible damage. Log findings separately instead of replacing a part based on the interval.'),
  inspect('Auxiliary drive belt — inspect','Engine','65','Check the poly-V belt condition. Check or adjust tension only as the installed drive design permits. Not the timing belts.'),
  inspect('Gearbox, final drive and driveshaft boots — inspect','Transmission','65','Inspect the gearbox and final drive for leaks or damage and check the driveshaft boots.',
  ['Gearbox and driveshaft boots inspection']),
  inspect('Manual gearbox oil level — check','Transmission','90','Check the oil level against the applicable GJG procedure. This does not set a gearbox oil replacement interval.',['Gearbox Oil Level']),
  inspect('Front ball joint boots — inspect','Suspension','39','Visually inspect the boots for leaks or damage. A defect is a separate repair.'),
  inspect('Brake system — inspect for leaks and damage','Brakes','58','Visually inspect accessible brake components and lines for leaks or damage. Keep this distinct from lining measurement, fluid level and fluid renewal.'),
  inspect('Track rod ends and boots — inspect','Steering','107','Check for free play and secure seating and inspect the boots.'),
  inspect('Exhaust system — inspect','Engine',null,'Check for leaks, damage and insecure mountings. Do not treat this as a scheduled lambda-sensor replacement.'),
  inspect('Underbody protection and line routing — inspect','Body','111','Inspect protection, panels and the routing or security of lines and connections. Record any defects.'),
  inspect('Coolant level and freeze protection — check','Cooling','69','Check the level and protective concentration. An unexplained low level needs investigation, not a scheduled drain.'),
  inspect('Brake fluid level — check','Brakes','47','Check the reservoir level with pad or lining wear in mind; low fluid warrants checking the cause. This is not the two-year fluid renewal.'),
  inspect('Headlamp aim — check','Visibility','98','Check beam aim using the correct lamp setup and adjust if needed.'),
  inspect('Road test — perform and record','Records','85','Record handling and drivability, abnormal noises and relevant fitted functions such as A/C. Diagnose faults separately.'),
  ...additions,
]
const profiles = new Map()
export function poloEquipmentProfile(vehicle, linkedBrake) {
  const opts = Array.isArray(vehicle.option_codes) ? vehicle.option_codes.map(v=>String(v).toUpperCase().trim()) : []
  const fixed=opts.includes('QG0') || opts.includes('QG2')
  const long=opts.includes('QG1')
  const mode=fixed===long?'unknown':fixed?'fixed':'longlife'
  if (!profiles.has(mode)) profiles.set(mode, {
    name:'Volkswagen Polo 9N · BBY',brand:'Volkswagen',fixedMode:mode,
    note:'2004 Polo 9N1 with BBY petrol and GJG manual gearbox. Volkswagen’s pre-2008 programme is broken into individual jobs. Existing reminders and history are not overwritten.',
    rules:[linkedBrake],
    documentRules:rules,
    sourceAudit:[
      {title:'Volkswagen AG · Polo 2002 onward · Maintenance, February 2018',href:source,detail:'Use printed pp. 5–11 for service identification and intervals, pp. 13–18 for the pre-2008 work, and pp. 20–24 for add-ons. Page references on each card identify the applicable method.'},
      {title:'Publisher’s contents and edition check',href:toc,detail:'The manufacturer’s manual is cited, not copied into the app. The existing Elsa workshop procedure remains preferred for brake fluid when available.'},
    ],
    conditional:[
      {item:'LongLife service indicator and programme',basis:'§2.1, §2.2.1, §2.6 · pp. 5–8, 16',condition:'If QG1 is active and running LongLife servicing, use the vehicle’s service interval display for the inspection and oil interval rather than fixed values. Verify the PR code on the data sticker and actual service setting.'},
      {item:'Sliding roof and optional washers',basis:'§2.6, §4 · pp. 17, 90, 103',condition:'If fitted, include headlamp washers in the function check; for a fitted sliding roof, check operation and clean and lubricate the guides using the VW method.'},
      {item:'Tyre repair kit and pressure-loss indicator',basis:'§2.6, §4 · pp. 17, 89',condition:'Only where fitted. Check repair kit contents and sealant date; perform the indicator’s basic setting if applicable.'},
      {item:'First-aid kit expiry and washer fluid',basis:'§2.6 · p. 16–18',condition:'Check any present first-aid kit for expired contents. Replenish washer fluid as required; these are not automatic replacements.'},
      {item:'Harsh use and locally applicable requirements',basis:'§2.2.1, §2.9 · pp. 8, 24–25, 34',condition:'Check the vehicle’s use and market-specific guidance before adopting shorter oil or filter intervals. Extreme-use oil guidance is separate from the normal fixed interval.'},
    ],
    excluded:[
      {item:'Diesel fuel filter and drainage, or a timed BBY petrol fuel-filter change',basis:'§2.2.3 / §2.8 · pp. 10, 21',condition:'The scheduled fuel-filter rows in these tables apply to diesel. No BBY petrol replacement cadence appears in these tables.'},
      {item:'Automatic gearbox ATF, including the hot-climate row',basis:'§2.8, §4.4 · pp. 21, 40',condition:'The hot-climate ATF note is for the 09G automatic, not the GJG manual. The manual level/condition check is included instead.'},
      {item:'Later-model fluid intervals and Germany-only emissions programme',basis:'§2.8 · p. 24',condition:'Do not apply the 2008-on first three-year fluid schedule or Germany-specific exhaust-test cadence to this 2004 car in Kenya.'},
      {item:'Fixed timing-belt replacement interval from a different engine',basis:'§2.2.4 / §2.8 · pp. 10–11, 22–23',condition:'Use the BBY inspection sequence. Diesel and 1.8-litre interval rows do not apply.'},
    ],
    owner:[
      {item:'Timing-belt replacement baseline',condition:'If belt age or prior work is unknown, have a competent workshop assess the history and condition. Record any preventive replacement separately rather than inventing a VW interval.'},
      {item:'Manual gearbox oil change, coolant renewal or other preventive jobs',condition:'These can be tracked as owner choices distinct from the applicable factory inspections. Preserve current owner settings.'},
    ],
  })
  return profiles.get(mode)
}
