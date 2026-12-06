/*
 * Axel – car lookup by plate number + service plans
 * --------------------------------------------------
 * 1. Looks the plate up in the Israeli government vehicle registry (data.gov.il):
 *    make, model, year, trim, engine code, fuel, tires, last test, license valid until.
 *    If the plate isn't a car, it looks in the two-wheeler registry (motorcycles, scooters).
 * 2. Checks the government list of open recalls (ריקול) for that plate.
 * 3. Picks a service plan: an exact plan for a known engine, otherwise a general plan by fuel type.
 *
 * Exact plans are based on the manufacturer schedules. Where the manufacturer gives no interval
 * (or a very long one) for an older, high-mileage car, the plan uses the common practical interval
 * and says so in the note.
 */
var AxelCars = (function () {
  'use strict';

  var API = 'https://data.gov.il/api/3/action/datastore_search';
  var REGISTRY = '053cea08-09bc-40ec-8f7a-156f0677aff3';   // private & commercial vehicles
  var RECALLS = '36bf1404-0be4-49d2-82dc-2f1ead4a8b93';    // vehicles with an open recall
  var BIKES = 'bf9df4e2-d90d-4c0a-a400-19e15af8e95f';      // two-wheelers (motorcycles, scooters)

  var MAKES = { 'סוזוקי': 'Suzuki', 'סקודה': 'Skoda', 'טויוטה': 'Toyota', 'יונדאי': 'Hyundai', 'קיה': 'Kia',
    'מאזדה': 'Mazda', 'פולקסווגן': 'Volkswagen', 'סיאט': 'Seat', 'אאודי': 'Audi', 'מיצובישי': 'Mitsubishi',
    'ניסאן': 'Nissan', 'הונדה': 'Honda', 'שברולט': 'Chevrolet', 'רנו': 'Renault', 'פיג\'ו': 'Peugeot', 'פיגו': 'Peugeot',
    'סיטרואן': 'Citroen', 'פורד': 'Ford', 'סובארו': 'Subaru', 'ב.מ.וו': 'BMW', 'מרצדס': 'Mercedes', 'דאציה': 'Dacia',
    'טסלה': 'Tesla', 'לקסוס': 'Lexus', 'אופל': 'Opel', 'פיאט': 'Fiat', 'ג\'ילי': 'Geely', 'MG': 'MG', 'BYD': 'BYD',
    'ג\'יפ': 'Jeep', 'לנד רובר': 'Land Rover', 'וולוו': 'Volvo', 'שרי': 'Chery',
    // motorcycles
    'קי.טי.אמ': 'KTM', 'ק.ט.מ': 'KTM', 'KTM': 'KTM', 'ימאהה': 'Yamaha', 'ימהה': 'Yamaha', 'קוואסאקי': 'Kawasaki', 'קווסאקי': 'Kawasaki',
    'דוקאטי': 'Ducati', 'טריומף': 'Triumph', 'הרלי': 'Harley-Davidson', 'סאן יאנג': 'SYM', 'קימקו': 'Kymco', 'וספה': 'Vespa',
    'אפריליה': 'Aprilia', 'הוסקוורנה': 'Husqvarna', 'האסקוורנה': 'Husqvarna', 'הוסקברנה': 'Husqvarna', 'גאס גאס': 'GasGas',
    'שרקו': 'Sherco', 'רויאל אנפילד': 'Royal Enfield', 'סי.אף.מוטו': 'CFMOTO', 'בנלי': 'Benelli', 'זונטס': 'Zontes', 'בטא מוטור': 'Beta' };
  var BIKE_TYPES = { 'אופנוע': 'Motorcycle', 'קטנוע': 'Scooter', 'טרקטורון': 'ATV', 'תלת': 'Trike' };
  var FUEL = { 'בנזין': 'petrol', 'דיזל': 'diesel', 'סולר': 'diesel', 'חשמל': 'electric', 'חשמל/בנזין': 'hybrid',
    'היברידי': 'hybrid', 'בנזין/חשמל': 'hybrid', 'גפ"מ': 'lpg' };

  function makeName(heb) {
    heb = String(heb || '');
    for (var k in MAKES) if (MAKES.hasOwnProperty(k) && heb.indexOf(k) > -1) return MAKES[k];
    return heb.replace(/\s+(יפן|צ'כיה|גרמניה|קוריאה|ספרד|צרפת|ארה"ב|סין|הודו|טורקיה|תאילנד|בריטניה|איטליה|רומניה|הונגריה|מקסיקו|אוסטריה|אוסטר|טאיוואן|טאיוו|אינדונזיה|ויאטנם)$/, '');
  }
  function fuelKind(heb) {
    heb = String(heb || '');
    if (/חשמל/.test(heb) && /בנזין|דיזל/.test(heb)) return 'hybrid';
    for (var k in FUEL) if (FUEL.hasOwnProperty(k) && heb.indexOf(k) > -1) return FUEL[k];
    return 'petrol';
  }
  function cleanPlate(p) { return String(p || '').replace(/\D/g, ''); }

  function query(resource, filters) {
    var url = API + '?resource_id=' + resource + '&filters=' + encodeURIComponent(JSON.stringify(filters));
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('The registry did not answer (' + r.status + ')');
      return r.json();
    }).then(function (j) {
      if (!j.success) throw new Error('The registry did not answer');
      return j.result.records || [];
    });
  }

  /** Looks up a plate. Resolves to { found, plate, make, model, year, trim, engine, fuel, tires, lastTest, testDue, recalls[] } */
  function lookup(plate) {
    var p = cleanPlate(plate);
    if (p.length < 5) return Promise.reject(new Error('Enter the car number (7 or 8 digits)'));
    return Promise.all([
      query(REGISTRY, { mispar_rechev: Number(p) }),
      query(RECALLS, { MISPAR_RECHEV: Number(p) }).catch(function () { return null; }),
      query(BIKES, { mispar_rechev: Number(p) }).catch(function () { return []; })
    ]).then(function (res) {
      var r = res[0][0], recalls = res[1] === null ? null : res[1].map(function (x) {
        return { id: x.RECALL_ID, type: x.SUG_RECALL || '', area: x.SUG_TAKALA || '', text: x.TEUR_TAKALA || '', opened: x.TAARICH_PTICHA || '' };
      });
      var b = !r && res[2][0];
      if (b) {
        var type = '';
        for (var t in BIKE_TYPES) if (BIKE_TYPES.hasOwnProperty(t) && String(b.sug_rechev_nm || '').indexOf(t) > -1) type = BIKE_TYPES[t];
        return {
          found: true, plate: p, kind: 'motorcycle',
          make: makeName(b.tozeret_nm), makeHeb: b.tozeret_nm || '', model: b.degem_nm || '', modelCode: b.degem_nm || '',
          year: b.shnat_yitzur ? String(b.shnat_yitzur) : '',
          trim: [type || b.sug_rechev_nm, b.hespek ? b.hespek + ' kW' : ''].filter(Boolean).join(' · '),
          engine: b.nefach_manoa ? b.nefach_manoa + 'cc' : '', fuel: fuelKind(b.sug_delek_nm), fuelHeb: b.sug_delek_nm || '',
          tires: [b.mida_zmig_kidmi, b.mida_zmig_ahori].filter(Boolean).join(' / ').replace(/(\d)X(\d)/g, '$1/$2'),
          onRoad: b.moed_aliya_lakvish || '', lastTest: '', testDue: '', color: '', recalls: recalls
        };
      }
      if (!r) return { found: false, plate: p };
      return {
        found: true, plate: p, kind: 'car',
        make: makeName(r.tozeret_nm), makeHeb: r.tozeret_nm || '',
        model: r.kinuy_mishari || r.degem_nm || '', modelCode: r.degem_nm || '',
        year: r.shnat_yitzur ? String(r.shnat_yitzur) : '', trim: r.ramat_gimur || '',
        engine: r.degem_manoa || '', fuel: fuelKind(r.sug_delek_nm), fuelHeb: r.sug_delek_nm || '',
        tires: r.zmig_kidmi === r.zmig_ahori ? (r.zmig_kidmi || '') : [r.zmig_kidmi, r.zmig_ahori].filter(Boolean).join(' / '),
        lastTest: r.mivchan_acharon_dt || '', testDue: r.tokef_dt || '', color: r.tzeva_rechev || '',
        recalls: recalls
      };
    });
  }

  /* ------------------------------------------------------------------------------------------
   * Service plans. Item names match the app's service list so existing "last done" data is kept.
   * ------------------------------------------------------------------------------------------ */
  var PLANS = [
    {
      id: 'suzuki-jimny-m13a',
      title: 'Suzuki Jimny 1.3 (M13A) · 1998–2018',
      match: function (c) { return c.make === 'Suzuki' && /JIMNY/i.test(c.model) && /M13A/i.test(c.engine); },
      exact: true,
      notes: 'Timing chain: no scheduled replacement. Off-road, dusty or short-trip driving counts as "severe": do oil and air filter sooner.',
      items: [
        ['Engine oil & filter', 15000, 12, '4.0 L 5W-30 (API SL/SM) + filter 16510-61A31. Many owners change every 10,000 km.'],
        ['Air filter', 45000, 36, 'Replace sooner (25,000–30,000 km) if you drive on dirt roads.'],
        ['Spark plugs', 60000, 48, '4 × iridium NGK IFR6J11. If yours are nickel (NGK BKR6E-11): every 45,000 km.'],
        ['Coolant', 45000, 36, 'About 5.2–5.9 L ethylene-glycol, silicate-free. Long-life (HOAT) coolant: 75,000 km / 4 years.'],
        ['Brake fluid', 30000, 24, 'About 0.9 L DOT 3 (SAE J1703).'],
        ['Gearbox oil', 50000, 36, '1.3 L 75W-90 GL-4. Official interval is 150,000 km / 10 years; 50,000 km is the usual practice on an older car.'],
        ['Transfer case oil', 50000, 36, '1.13 L 75W-90 GL-4. No official interval; 50,000 km is the usual practice.'],
        ['Front & rear diff oil', 50000, 36, '80W-90 GL-5 hypoid: front 1.65 L, rear 1.35 L. No official interval; 50,000 km is the usual practice.'],
        ['Drive belt', 90000, 72, 'Accessory (alternator / A/C) belt.'],
        ['Fuel filter', 210000, null, 'In-tank petrol filter.']
      ],
      drop: []
    },
    {
      id: 'skoda-vw-10tsi-ea211',
      title: 'Skoda Fabia III 1.0 TSI (DKL) · 2018–2020 schedule',
      match: function (c) { return /Skoda|Volkswagen|Seat/.test(c.make) && /^(DKL|DKR|CHZ)/i.test(c.engine); },
      exact: true,
      notes: 'Fixed service every 15,000 km or 1 year. Timing belt: no scheduled replacement (inspection only). Coolant is long-life: check the level, no scheduled change.',
      items: [
        ['Engine oil & filter', 15000, 12, 'VW-approved oil (spec on the service sticker, usually VW 504.00/508.00).'],
        ['Air filter', 90000, 72, 'Clean the housing when replacing.'],
        ['Cabin filter', 30000, 24, 'Dust and pollen filter.'],
        ['Spark plugs', 60000, 48, '3 plugs (3-cylinder engine).'],
        ['Brake fluid', null, 24, 'DOT 4. First change at 3 years, then every 2 years.']
      ],
      drop: ['Coolant']
    }
  ];

  var GENERAL = {
    petrol: { title: 'General petrol car schedule', items: [
      ['Engine oil & filter', 15000, 12, 'Check the owner\'s manual for the exact oil grade.'],
      ['Air filter', 30000, 24, ''], ['Cabin filter', 15000, 12, ''], ['Spark plugs', 45000, 36, ''],
      ['Brake fluid', null, 24, ''], ['Coolant', 60000, 48, '']] },
    diesel: { title: 'General diesel car schedule', items: [
      ['Engine oil & filter', 15000, 12, 'Use oil approved for diesel engines with a particulate filter (DPF).'],
      ['Air filter', 30000, 24, ''], ['Cabin filter', 15000, 12, ''], ['Fuel filter', 30000, 24, 'Diesel fuel filter.'],
      ['Brake fluid', null, 24, ''], ['Coolant', 60000, 48, '']] },
    hybrid: { title: 'General hybrid car schedule', items: [
      ['Engine oil & filter', 15000, 12, ''], ['Air filter', 30000, 24, ''], ['Cabin filter', 15000, 12, ''],
      ['Spark plugs', 90000, 72, 'Usually long-life iridium plugs.'], ['Brake fluid', null, 24, ''],
      ['Coolant', 90000, 60, ''], ['Hybrid battery check', 15000, 12, 'Battery health check at the service.']] },
    electric: { title: 'General electric car schedule', items: [
      ['Cabin filter', 15000, 12, ''], ['Brake fluid', null, 24, ''], ['Tire rotation', 10000, null, ''],
      ['Battery coolant check', 30000, 24, 'Check at the service.']] },
    motorcycle: { title: 'General motorcycle schedule (km)', drop: ['Cabin filter', 'Tire rotation'], items: [
      ['Engine oil & filter', 6000, 12, 'Check the owner\'s manual for the oil grade (JASO MA for wet-clutch bikes).'],
      ['Air filter', 12000, 24, 'Sooner on dusty roads.'], ['Spark plugs', 12000, 24, ''],
      ['Chain & sprockets check', 1000, 1, 'Clean, lube and adjust the slack.'], ['Brake pads check', 5000, 6, ''],
      ['Tires check', 3000, 3, 'Pressure, wear and cracks.'], ['Brake fluid', null, 24, ''], ['Coolant', 24000, 36, 'Liquid-cooled bikes only.'],
      ['Fork oil', 20000, 24, ''], ['Valve clearance check', 24000, null, '']] },
    motorcycleHours: { title: 'General off-road motorcycle schedule (engine hours)', drop: ['Cabin filter', 'Tire rotation'], items: [
      ['Engine oil & filter', 15, 12, 'Check the owner\'s manual for the oil grade and how often to change the filter.'],
      ['Air filter', 5, null, 'Clean and re-oil; more often in dust and sand.'], ['Spark plugs', 50, 24, ''],
      ['Chain & sprockets check', 5, 3, 'Clean, lube and adjust the slack.'], ['Brake pads check', 15, 6, ''],
      ['Tires & spokes check', 5, 3, 'Pressure, wear, spoke tension.'], ['Brake fluid', null, 12, ''], ['Coolant', 100, 24, ''],
      ['Fork oil', 50, 24, ''], ['Shock service', 100, 24, ''], ['Valve clearance check', 30, null, '']] }
  };

  /** Returns the plan for a car looked up by lookup(). */
  function planFor(car) {
    for (var i = 0; i < PLANS.length; i++) if (PLANS[i].match(car)) return PLANS[i];
    var g = car.kind === 'motorcycle' ? GENERAL[car.unit === 'hours' ? 'motorcycleHours' : 'motorcycle'] : GENERAL[car.fuel] || GENERAL.petrol;
    return { id: 'general-' + (car.kind === 'motorcycle' ? 'motorcycle' : (car.fuel || 'petrol')), title: g.title, exact: false,
      notes: 'There is no exact plan for this model in Axel yet, so this is a general schedule. Check the owner\'s manual or the service booklet and adjust.',
      items: g.items, drop: g.drop || [] };
  }

  return { lookup: lookup, planFor: planFor, cleanPlate: cleanPlate, PLANS: PLANS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AxelCars;
