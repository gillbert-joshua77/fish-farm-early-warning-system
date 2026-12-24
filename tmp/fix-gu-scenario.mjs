import { readFileSync, writeFileSync } from "node:fs";

const path = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/gu.ts`
  : "apps/desktop/src/i18n/messages/gu.ts";

const text = readFileSync(path, "utf8");
const lines = text.split("\n");

const start = lines.findIndex((l) => l.includes('"scenario.kicker"'));
if (start < 0) {
  console.error("scenario block not found; kicker index -1");
  process.exit(1);
}

const before = lines.slice(0, start);

function g(...args) {
  return args.join("");
}

const block = [
  g('  "scenario.kicker": "', "દृશ્ય સંદર્ભ પરિદृશ્ય (માત્ર ચિત્રાત્મક)", '",'),
  g('  "scenario.title": "', "દृશ્ય સંદર્ભ પરિદृશ્ય", '",'),
  g('  "scenario.description": "', "એક ચિત્રાત્મક હવામાન કે હવામાન-પેટર્ણ પરિદृશ્ય પસંદ કરો જે એક એક્સ્પો મુલાકાતીને એવી બાહ્ય સંદર્ભ સમજવામાં મદદ કરે છે જે માછલી-ખેતર ઓપરેટર ધ્યાનમાં લેતો હોઈ શકે છે. આ ફક્ત દृશ્ય-સંદર્ભ દृશ્ય છે. તે માપેલ તળાવ વાંચન, અનુમાન, ચેતવણી કે જૈવિક ગણતરી બદલતું નથી.", '",'),
  g('  "scenario.noSelection.title": "', "કોઈ પરિદृશ્ય પસંદ કર્યું નથી", '",'),
  '  "scenario.noSelection.body":',
  g('    "', "કોઈ પરિદृશ્ય પસંદ કર્યું નથી. આ એક તટસ્થ ડિફોલ્ટ દृશ્ય છે. તે સામાન્ય તળાવ સ્થિતિ ચકાસે નહીં.", '",'),
  g('  "scenario.selectorLabel": "', "દृશ્ય સંદર્ભ પરિદृશ્ય પસંદકર્તા", '",'),
  g('  "scenario.clearLabel": "', "પરિદृશ્ય સાફ કરો / સામાન્ય દृશ્ય પર પરત", '",'),
  '  "scenario.clearHint":',
  g('    "', "પરિદृશ્ય સાફ કરવાથી તટસ્થ કોઈ-પસંદ-નથી દृશ્ય પર પરત આવો. પસંદગી ફક્ત સ્થાનિક પ્રસ્તુતિ છે અને સંગ્રહિત થતી નથી.", '",'),
  g('  "scenario.banner": "', "સિમ્યુલેટેડ પરિદृશ્ય — ફક્ત દृશ્ય સંદર્ભ", '",'),
  '  "scenario.notLiveNote":',
  g('    "', "આ પસંદ કરેલ પરિદृશ્ય ફક્ત દृશ્ય-સંદર્ભ ચિત્રાત્મક છે. તે માપેલ તળાવ વાંચન, અનુમાન, ચેતવણી કે જૈવિક ગણતરી બદલતું નથી.", '",'),
  '  "scenario.notImplicationNote":',
  g('    "', "આ દृશ્ય એ બતાવતું નથી કે બધા છ પરિદृશ્યો હવે થઈ રહ્યા છે.", '",'),
  '  "scenario.noWeatherCall":',
  g('    "', "આ પરિદृશ્ય પસંદકર્તા લાઇવ હવામાન પૂર્વકર્તાને કોલ કરતું નથી અને પરિદृશ્ય સંદર્ભને વર્તમાન કે અનુમાન હવામાન સાથે મિશ્રિત કરતું નથી.", '",'),
  '  "scenario.replaySeparate":',
  g('    "', "પરિદृશ્ય સંદર્ભ ઐતિહાસિક રીપ્લેથી અલગ રાખવામાં આવ્યો છે. જો રીપ્લે સક્રિય હોય, તો પરિદृશ્ય પસંદકર્તા છુપાવવામાં આવે છે, જેથી રીપ્લે એવી પરિદृશ્ય સાથે દર્શાવાતું નથી જે ઐતિહાસિક હવામાન લાગે.", '",'),
  g('  "scenario.heavyRain.label": "', "ભારે વરસાદ / વરસાદની ઘટના", '",'),
  g('  "scenario.heavyRain.cue": "', "ચિત્રાત્મક વરસાદ-સંદર્ભ દृશ્ય", '",'),
  '  "scenario.heavyRain.explanation":',
  g('    "', "ચિત્રાત્મક વરસાદ-સંદર્ભ દृશ્ય. વરસાદ પ્રવાહ અને તળાવ-સ્તર સંચાલન માટે સંબંધિત હોઈ શકે છે, પરંતુ આ દृશ્ય વરસાદનું માપ નથી અને માપેલ તળાવ પ્રતિક્રિયા બતાવતું નથી.", '",'),
  g('  "scenario.extremeHeat.label": "', "ચરમ ગરમી / લૂણા", '",'),
  g('  "scenario.extremeHeat.cue": "', "ચિત્રાત્મક ગરમી-સંદર્ભ દृશ્ય", '",'),
  '  "scenario.extremeHeat.explanation":',
  g('    "', "ચિત્રાત્મક ગરમી-સંદર્ભ દृશ્ય. તે તળાવ-તાપમાન વાંચન કે ઓગળેલી ઓક્સિજનની અનુમાન નથી.", '",'),
  g('  "scenario.cloudy.label": "', "વાદળી / ઓછી-સૂર્યપ્રકાશ સમયગાળો", '",'),
  g('  "scenario.cloudy.cue": "', "ચિત્રાત્મક ઓછી-સૂર્યપ્રકાશ દृશ્ય", '",'),
  '  "scenario.cloudy.explanation":',
  g('    "', "ચિત્રાત્મક ઓછી-સૂર્યપ્રકાશ દृશ્ય. તે માપેલ વાદળી નિરીક્ષણ કે ફોટોસિંથેસિસ, ઓગળેલી ઓક્સિજન કે તળાવ રસાયણશાસ્ત્રની અનુમાન નથી.", '",'),
  g('  "scenario.elNino.label": "', "એલ નિન્યો", '",'),
  g('  "scenario.elNino.cue": "', "હવામાન-પેટર્ણ સંદર્ભ દृશ્ય", '",'),
  '  "scenario.elNino.explanation":',
  g('    "', "હવામાન-પેટર્ણ સંદર્ભ દृશ્ય. એલ નિન્યો એ મોટા પ્રમાણનો હવામાન-પેટર્ણ છે. અસરો પ્રદેશ અને ઋતુ મુજબ અલગ હોય છે; તે સ્થાનિક હવામાન નિરીક્ષણ કે સ્થાનિક અનુમાન નથી.", '",'),
  g('  "scenario.laNina.label": "', "લા નીના", '",'),
  g('  "scenario.laNina.cue": "', "હવામાન-પેટર્ણ સંદર્ભ દृશ્ય", '",'),
  '  "scenario.laNina.explanation":',
  g('    "', "હવામાન-પેટર્ણ સંદર્ભ દृશ્ય. લા નીના એ મોટા પ્રમાણનો હવામાન-પેટર્ણ છે. અસરો પ્રદેશ અને ઋતુ મુજબ અલગ હોય છે; તે સ્થાનિક હવામાન નિરીક્ષણ કે સ્થાનિક અનુમાન નથી.", '",'),
  g('  "scenario.cyclone.label": "', "ચક્રવાત / તીવ્ર તાવ", '",'),
  g('  "scenario.cyclone.cue": "', "ચિત્રાત્મક તીવ્ર તાવ સંદર્ભ દृશ્ય માત્ર", '",'),
  '  "scenario.cyclone.explanation":',
  g('    "', "ચિત્રાત્મક તીવ્ર તાવ સંદર્ભ દृશ્ય માત્ર. તે સક્રિય ચક્રવાત ચેતવણી, સ્થાનિક ચેતવણી કે અનુમાન નથી. કોઈ સક્રિય-ઘટના સ્થિતિ દર્શાવવામાં આવતી નથી.", '",'),
  "  // draft gu translations end",
];

const out = [...before, ...block, "", "}"].join("\n");
writeFileSync(path, out, "utf8");
console.log("rewrote gu.ts scenario block; lines before", before.length, "block", block.length);
